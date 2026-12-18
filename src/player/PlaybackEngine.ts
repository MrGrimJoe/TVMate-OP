import * as dashjs from 'dashjs';
import Hls from 'hls.js';
import { classifyMediaUrl } from '../media/urlClassifier';
import { redactUrl } from '../security/cryptoVault';
import type { AspectRatioMode, MediaFormat, PlaybackTarget } from '../types/media';
import { findActiveCueText, parseSubtitleContent, type SubtitleCue } from './subtitleParser';

export type EnginePlaybackStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'reconnecting'
  | 'ended'
  | 'failed'
  | 'unsupported'
  | 'gateway_required';

export interface QualityOption {
  id: string;
  label: string;
  height?: number;
  bitrateKbps?: number;
}

export interface TrackOption {
  id: string;
  label: string;
  language?: string;
  isExternal?: boolean;
}

export interface EngineStats {
  engineName: 'HLS.js' | 'Native HLS' | 'dash.js' | 'HTML5 Media' | 'WebRTC' | 'MJPEG' | 'None';
  resolution?: string;
  bitrateKbps?: number;
  droppedFrames?: number;
  formatLabel?: string;
}

export interface PlaybackSnapshot {
  status: EnginePlaybackStatus;
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  aspectRatio: AspectRatioMode;
  isLive: boolean;
  seekable: boolean;
  qualities: QualityOption[];
  currentQualityId: string;
  audioTracks: TrackOption[];
  currentAudioTrackId: string;
  subtitleTracks: TrackOption[];
  currentSubtitleTrackId: string;
  subtitleOffsetSeconds: number;
  activeSubtitleText: string;
  stats: EngineStats;
  errorMessage?: string;
  reconnectAttempt: number;
  isAudioOnly: boolean;
}

type SnapshotListener = (snapshot: PlaybackSnapshot) => void;

export class PlaybackEngine {
  private videoEl: HTMLVideoElement | null = null;
  private hls: Hls | null = null;
  private dashPlayer: dashjs.MediaPlayerClass | null = null;
  private rtcPeer: RTCPeerConnection | null = null;
  private listeners = new Set<SnapshotListener>();
  private currentTarget: PlaybackTarget | null = null;
  private externalSubtitles = new Map<string, SubtitleCue[]>();
  private reconnectTimer: number | null = null;
  private autoReconnectEnabled = true;
  private preferLowLatency = false;
  private destroyed = false;

  private snapshot: PlaybackSnapshot = {
    status: 'idle',
    currentTime: 0,
    duration: 0,
    bufferedEnd: 0,
    volume: 1,
    muted: false,
    playbackRate: 1,
    aspectRatio: 'fit',
    isLive: false,
    seekable: false,
    qualities: [],
    currentQualityId: 'auto',
    audioTracks: [],
    currentAudioTrackId: 'default',
    subtitleTracks: [],
    currentSubtitleTrackId: 'off',
    subtitleOffsetSeconds: 0,
    activeSubtitleText: '',
    stats: { engineName: 'None' },
    reconnectAttempt: 0,
    isAudioOnly: false,
  };

  private cleanups: Array<() => void> = [];

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(patch: Partial<PlaybackSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  configure(opts: {
    autoReconnect?: boolean;
    preferLowLatency?: boolean;
    aspectRatio?: AspectRatioMode;
    playbackRate?: number;
  }): void {
    if (opts.autoReconnect !== undefined) this.autoReconnectEnabled = opts.autoReconnect;
    if (opts.preferLowLatency !== undefined) this.preferLowLatency = opts.preferLowLatency;
    if (opts.aspectRatio !== undefined) this.emit({ aspectRatio: opts.aspectRatio });
    if (opts.playbackRate !== undefined) this.setPlaybackRate(opts.playbackRate);
  }

  attachVideoElement(video: HTMLVideoElement | null): void {
    if (this.videoEl === video) return;
    this.detachVideoListeners();
    this.videoEl = video;
    if (!video) return;

    video.volume = this.snapshot.volume;
    video.muted = this.snapshot.muted;
    video.playbackRate = this.snapshot.playbackRate;

    const onPlay = () => this.emit({ status: 'playing', errorMessage: undefined, reconnectAttempt: 0 });
    const onPause = () => {
      if (this.snapshot.status !== 'ended' && this.snapshot.status !== 'failed') {
        this.emit({ status: 'paused' });
      }
    };
    const onWaiting = () => {
      if (this.snapshot.status === 'playing' || this.snapshot.status === 'loading') {
        this.emit({ status: 'buffering' });
      }
    };
    const onPlaying = () => {
      this.emit({ status: 'playing', errorMessage: undefined, reconnectAttempt: 0 });
    };
    const onEnded = () => this.emit({ status: 'ended' });

    const onTimeUpdate = () => {
      if (!this.videoEl) return;
      const currentTime = Number.isFinite(this.videoEl.currentTime) ? this.videoEl.currentTime : 0;
      const duration = Number.isFinite(this.videoEl.duration) ? this.videoEl.duration : 0;
      const buffered = this.videoEl.buffered;
      const bufferedEnd = buffered.length > 0 ? buffered.end(buffered.length - 1) : 0;

      const seekable =
        this.videoEl.seekable.length > 0 &&
        Number.isFinite(duration) &&
        duration > 0 &&
        (!this.snapshot.isLive || Boolean(this.currentTarget?.supportsTimeshift));

      let activeSubtitleText = '';
      const subId = this.snapshot.currentSubtitleTrackId;
      if (subId !== 'off' && this.externalSubtitles.has(subId)) {
        activeSubtitleText = findActiveCueText(
          this.externalSubtitles.get(subId)!,
          currentTime,
          this.snapshot.subtitleOffsetSeconds
        );
      }

      const resolution =
        this.videoEl.videoWidth && this.videoEl.videoHeight
          ? `${this.videoEl.videoWidth}x${this.videoEl.videoHeight}`
          : this.snapshot.stats.resolution;

      const qualityMetrics =
        typeof this.videoEl.getVideoPlaybackQuality === 'function'
          ? this.videoEl.getVideoPlaybackQuality()
          : undefined;

      this.emit({
        currentTime,
        duration: Number.isFinite(duration) ? duration : 0,
        bufferedEnd,
        seekable,
        activeSubtitleText,
        stats: {
          ...this.snapshot.stats,
          resolution,
          droppedFrames: qualityMetrics?.droppedVideoFrames,
        },
      });
    };

    const onError = () => {
      const mediaErr = this.videoEl?.error;
      const reason = mediaErr
        ? `Media error code ${mediaErr.code}${mediaErr.message ? `: ${mediaErr.message}` : ''}`
        : 'The stream could not be decoded or reached.';
      this.handlePlaybackFailure(reason);
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('ended', onEnded);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('durationchange', onTimeUpdate);
    video.addEventListener('error', onError);

    this.cleanups.push(() => {
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('durationchange', onTimeUpdate);
      video.removeEventListener('error', onError);
    });
  }

  private detachVideoListeners(): void {
    for (const fn of this.cleanups) fn();
    this.cleanups = [];
  }

  private teardownAdapters(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    if (this.dashPlayer) {
      try {
        this.dashPlayer.reset();
      } catch {
        // Ignore cleanup errors
      }
      this.dashPlayer = null;
    }
    if (this.rtcPeer) {
      try {
        this.rtcPeer.close();
      } catch {
        // Ignore cleanup errors
      }
      this.rtcPeer = null;
    }
    if (this.videoEl) {
      this.videoEl.pause();
      this.videoEl.srcObject = null;
      this.videoEl.removeAttribute('src');
      this.videoEl.load();
    }
  }

  async load(target: PlaybackTarget): Promise<void> {
    if (this.destroyed) return;
    this.teardownAdapters();
    this.currentTarget = target;

    const classification = classifyMediaUrl(target.streamUrl);
    if (!classification.isValid) {
      this.emit({
        status: 'failed',
        errorMessage: classification.validationError || 'Invalid media URL.',
        stats: { engineName: 'None' },
      });
      return;
    }

    const format: MediaFormat =
      target.formatHint && target.formatHint !== 'unknown'
        ? target.formatHint
        : classification.expectedFormat;

    if (format === 'rtsp' || format === 'rtp' || format === 'udp') {
      if (target.gatewayUrl) {
        // User supplied an explicit gateway URL (e.g. HLS/WebRTC bridge)
        const bridged: PlaybackTarget = {
          ...target,
          streamUrl: target.gatewayUrl,
          formatHint: target.gatewayUrl.includes('.m3u8') ? 'hls' : 'webrtc',
        };
        return this.load(bridged);
      }
      this.emit({
        status: 'gateway_required',
        isLive: true,
        seekable: false,
        errorMessage: `${format.toUpperCase()} streams cannot be decoded directly in a browser without a compatible WebRTC/HLS gateway.`,
        stats: { engineName: 'None', formatLabel: format.toUpperCase() },
      });
      return;
    }

    if (format === 'm3u_playlist' || format === 'xmltv') {
      this.emit({
        status: 'unsupported',
        errorMessage:
          'This URL points to a playlist or guide file rather than a playable media stream. Import it in Source Manager instead.',
        stats: { engineName: 'None', formatLabel: format.toUpperCase() },
      });
      return;
    }

    const isAudioOnly = format === 'mp3' || format === 'aac' || format === 'wav';

    this.emit({
      status: 'loading',
      currentTime: 0,
      duration: 0,
      bufferedEnd: 0,
      isLive: target.isLive,
      seekable: !target.isLive || Boolean(target.supportsTimeshift),
      qualities: [],
      currentQualityId: 'auto',
      audioTracks: [],
      currentAudioTrackId: 'default',
      subtitleTracks: Array.from(this.externalSubtitles.keys()).map((k) => ({
        id: k,
        label: k,
        isExternal: true,
      })),
      activeSubtitleText: '',
      errorMessage: undefined,
      reconnectAttempt: 0,
      isAudioOnly,
      stats: { engineName: 'None', formatLabel: format.toUpperCase() },
    });

    this.updateMediaSession(target);

    if (format === 'mjpeg') {
      this.emit({
        status: 'playing',
        isLive: true,
        seekable: false,
        stats: { engineName: 'MJPEG', formatLabel: 'MJPEG' },
      });
      return;
    }

    const video = this.videoEl;
    if (!video) return;

    if (format === 'webrtc') {
      await this.loadWebRtc(target.streamUrl, video);
      return;
    }

    if (format === 'dash') {
      this.loadDash(target.streamUrl, video, target.resumePositionSeconds);
      return;
    }

    if (format === 'hls' || target.streamUrl.toLowerCase().includes('.m3u8')) {
      this.loadHls(target.streamUrl, video, target.resumePositionSeconds);
      return;
    }

    // HTML5 direct media (MP4, WebM, MP3, AAC, WAV, or unclassified HTTP stream)
    this.emit({ stats: { engineName: 'HTML5 Media', formatLabel: format.toUpperCase() } });
    video.src = target.streamUrl;
    if (target.resumePositionSeconds && target.resumePositionSeconds > 3 && !target.isLive) {
      video.addEventListener(
        'loadedmetadata',
        () => {
          if (this.videoEl && target.resumePositionSeconds! < this.videoEl.duration - 5) {
            this.videoEl.currentTime = target.resumePositionSeconds!;
          }
        },
        { once: true }
      );
    }
    try {
      await video.play();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        this.emit({ status: 'paused' });
      } else {
        this.handlePlaybackFailure(
          `Could not start playback for ${redactUrl(target.streamUrl)}. Verify CORS headers and media codec support.`
        );
      }
    }
  }

  private loadHls(url: string, video: HTMLVideoElement, resumeAt?: number): void {
    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: this.preferLowLatency,
        backBufferLength: 60,
        startPosition: resumeAt && resumeAt > 3 ? resumeAt : -1,
      });
      this.hls = hls;
      this.emit({ stats: { engineName: 'HLS.js', formatLabel: 'HLS' } });

      hls.loadSource(url);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        const qualities: QualityOption[] = [
          { id: 'auto', label: 'Auto' },
          ...data.levels.map((lvl, idx) => ({
            id: String(idx),
            label: lvl.height ? `${lvl.height}p` : `${Math.round(lvl.bitrate / 1000)} kbps`,
            height: lvl.height,
            bitrateKbps: Math.round(lvl.bitrate / 1000),
          })),
        ];

        const audioTracks: TrackOption[] = hls.audioTracks.map((t, idx) => ({
          id: String(idx),
          label: t.name || t.lang || `Audio ${idx + 1}`,
          language: t.lang,
        }));

        const embeddedSubs: TrackOption[] = hls.subtitleTracks.map((t, idx) => ({
          id: `hls_sub_${idx}`,
          label: t.name || t.lang || `Subtitle ${idx + 1}`,
          language: t.lang,
        }));

        const externalSubs: TrackOption[] = Array.from(this.externalSubtitles.keys()).map((k) => ({
          id: k,
          label: k,
          isExternal: true,
        }));

        this.emit({
          qualities,
          audioTracks,
          currentAudioTrackId: hls.audioTrack >= 0 ? String(hls.audioTrack) : 'default',
          subtitleTracks: [...embeddedSubs, ...externalSubs],
        });

        video.play().catch(() => {
          this.emit({ status: 'paused' });
        });
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
        const lvl = hls.levels[data.level];
        if (lvl) {
          this.emit({
            stats: {
              ...this.snapshot.stats,
              bitrateKbps: Math.round(lvl.bitrate / 1000),
              resolution: lvl.width && lvl.height ? `${lvl.width}x${lvl.height}` : this.snapshot.stats.resolution,
            },
          });
        }
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          this.handlePlaybackFailure('HLS network error while fetching stream segments.');
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        } else {
          this.handlePlaybackFailure(`Fatal HLS error: ${data.details}`);
        }
      });
      return;
    }

    // Native HLS fallback (Safari / iOS)
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      this.emit({ stats: { engineName: 'Native HLS', formatLabel: 'HLS' } });
      video.src = url;
      video.play().catch(() => {
        this.emit({ status: 'paused' });
      });
      return;
    }

    this.emit({
      status: 'unsupported',
      errorMessage: 'HLS playback is not supported in this browser.',
    });
  }

  private loadDash(url: string, video: HTMLVideoElement, resumeAt?: number): void {
    try {
      const player = dashjs.MediaPlayer().create();
      this.dashPlayer = player;
      this.emit({ stats: { engineName: 'dash.js', formatLabel: 'MPEG-DASH' } });
      player.initialize(video, url, true);
      if (resumeAt && resumeAt > 3) {
        player.seek(resumeAt);
      }

      player.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => {
        const reps = player.getRepresentationsByType('video') || [];
        const qualities: QualityOption[] = [
          { id: 'auto', label: 'Auto' },
          ...reps.map((r, idx) => ({
            id: String(idx),
            label: r.height ? `${r.height}p` : `${Math.round(r.bitrateInKbit)} kbps`,
            height: r.height,
            bitrateKbps: Math.round(r.bitrateInKbit),
          })),
        ];

        const audioTracks = (player.getTracksFor('audio') || []).map((t, idx) => ({
          id: String(idx),
          label: t.lang || `Audio ${idx + 1}`,
          language: t.lang || undefined,
        }));

        this.emit({ qualities, audioTracks });
      });

      player.on(dashjs.MediaPlayer.events.ERROR, (e) => {
        const msg = typeof e === 'object' && e && 'error' in e ? String((e as { error?: { message?: string } }).error?.message || 'MPEG-DASH playback error') : 'MPEG-DASH playback error';
        this.handlePlaybackFailure(msg);
      });
    } catch (err) {
      this.handlePlaybackFailure(err instanceof Error ? err.message : 'Failed to initialize MPEG-DASH engine.');
    }
  }

  private async loadWebRtc(url: string, video: HTMLVideoElement): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') {
      this.emit({
        status: 'unsupported',
        errorMessage: 'WebRTC is not supported in this browser.',
      });
      return;
    }

    try {
      this.emit({ stats: { engineName: 'WebRTC', formatLabel: 'WebRTC / WHEP' } });
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      this.rtcPeer = pc;
      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.addTransceiver('audio', { direction: 'recvonly' });

      pc.ontrack = (event) => {
        if (event.streams[0]) {
          video.srcObject = event.streams[0];
          video.play().catch(() => {
            this.emit({ status: 'paused' });
          });
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const endpoint = url.replace(/^webrtc:/i, 'https:');
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/sdp' },
        body: offer.sdp,
      });

      if (!res.ok) {
        throw new Error(`WebRTC signaling endpoint returned HTTP ${res.status}.`);
      }

      const answerSdp = await res.text();
      await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
    } catch (err) {
      this.handlePlaybackFailure(
        err instanceof Error
          ? err.message
          : 'WebRTC connection failed. Verify WHEP signaling endpoint and CORS.'
      );
    }
  }

  private handlePlaybackFailure(reason: string): void {
    const attempt = this.snapshot.reconnectAttempt + 1;
    if (
      this.autoReconnectEnabled &&
      this.currentTarget?.isLive &&
      attempt <= 3 &&
      !this.destroyed
    ) {
      const delayMs = Math.min(8000, attempt * 2000);
      this.emit({
        status: 'reconnecting',
        reconnectAttempt: attempt,
        errorMessage: `${reason} Reconnecting (${attempt}/3)...`,
      });
      this.reconnectTimer = window.setTimeout(() => {
        if (this.currentTarget && !this.destroyed) {
          void this.load(this.currentTarget);
        }
      }, delayMs);
    } else {
      this.emit({
        status: 'failed',
        errorMessage: reason,
      });
    }
  }

  async retry(): Promise<void> {
    if (!this.currentTarget) return;
    this.emit({ reconnectAttempt: 0 });
    await this.load(this.currentTarget);
  }

  togglePlayPause(): void {
    const v = this.videoEl;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }

  seekTo(seconds: number): void {
    const v = this.videoEl;
    if (!v || !this.snapshot.seekable) return;
    const clamped = Math.max(0, Math.min(seconds, this.snapshot.duration || seconds));
    v.currentTime = clamped;
    this.emit({ currentTime: clamped });
  }

  seekRelative(deltaSeconds: number): void {
    this.seekTo(this.snapshot.currentTime + deltaSeconds);
  }

  setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    if (this.videoEl) {
      this.videoEl.volume = clamped;
      if (clamped > 0 && this.videoEl.muted) {
        this.videoEl.muted = false;
      }
    }
    this.emit({ volume: clamped, muted: clamped === 0 ? true : false });
  }

  toggleMute(): void {
    const nextMuted = !this.snapshot.muted;
    if (this.videoEl) {
      this.videoEl.muted = nextMuted;
    }
    this.emit({ muted: nextMuted });
  }

  setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.25, Math.min(2, rate));
    if (this.videoEl && !this.snapshot.isLive) {
      this.videoEl.playbackRate = clamped;
    }
    this.emit({ playbackRate: clamped });
  }

  setAspectRatio(aspectRatio: AspectRatioMode): void {
    this.emit({ aspectRatio });
  }

  setQuality(qualityId: string): void {
    if (this.hls) {
      this.hls.currentLevel = qualityId === 'auto' ? -1 : Number(qualityId);
    } else if (this.dashPlayer) {
      if (qualityId === 'auto') {
        this.dashPlayer.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: true } } } });
      } else {
        this.dashPlayer.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: false } } } });
        this.dashPlayer.setRepresentationForTypeByIndex('video', Number(qualityId));
      }
    }
    this.emit({ currentQualityId: qualityId });
  }

  setAudioTrack(trackId: string): void {
    if (this.hls) {
      this.hls.audioTrack = Number(trackId);
    } else if (this.dashPlayer) {
      const tracks = this.dashPlayer.getTracksFor('audio');
      const idx = Number(trackId);
      if (tracks[idx]) {
        this.dashPlayer.setCurrentTrack(tracks[idx]);
      }
    }
    this.emit({ currentAudioTrackId: trackId });
  }

  setSubtitleTrack(trackId: string): void {
    if (this.hls) {
      if (trackId.startsWith('hls_sub_')) {
        this.hls.subtitleTrack = Number(trackId.replace('hls_sub_', ''));
        this.hls.subtitleDisplay = true;
      } else {
        this.hls.subtitleTrack = -1;
        this.hls.subtitleDisplay = false;
      }
    }
    this.emit({ currentSubtitleTrackId: trackId, activeSubtitleText: '' });
  }

  loadExternalSubtitle(label: string, rawContent: string): number {
    const cues = parseSubtitleContent(rawContent);
    if (cues.length === 0) {
      throw new Error('No valid SRT or WebVTT subtitle cues were found in this file.');
    }
    const id = `ext_sub_${Date.now()}`;
    this.externalSubtitles.set(id, cues);
    const updatedTracks: TrackOption[] = [
      ...this.snapshot.subtitleTracks,
      { id, label, isExternal: true },
    ];
    this.emit({
      subtitleTracks: updatedTracks,
      currentSubtitleTrackId: id,
    });
    return cues.length;
  }

  adjustSubtitleSync(deltaSeconds: number): void {
    const next = Math.round((this.snapshot.subtitleOffsetSeconds + deltaSeconds) * 10) / 10;
    this.emit({ subtitleOffsetSeconds: next });
  }

  resetSubtitleSync(): void {
    this.emit({ subtitleOffsetSeconds: 0 });
  }

  async togglePictureInPicture(): Promise<boolean> {
    if (!this.videoEl || !document.pictureInPictureEnabled) return false;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await this.videoEl.requestPictureInPicture();
      }
      return true;
    } catch {
      return false;
    }
  }

  private updateMediaSession(target: PlaybackTarget): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: target.title,
        artist: target.subtitle || (target.isLive ? 'Live TV' : 'TVmate OP'),
        album: 'TVmate OP',
        artwork: target.poster ? [{ src: target.poster }] : [],
      });
      navigator.mediaSession.setActionHandler('play', () => this.videoEl?.play().catch(() => {}));
      navigator.mediaSession.setActionHandler('pause', () => this.videoEl?.pause());
      if (!target.isLive) {
        navigator.mediaSession.setActionHandler('seekbackward', () => this.seekRelative(-10));
        navigator.mediaSession.setActionHandler('seekforward', () => this.seekRelative(10));
      }
    } catch {
      // Ignore MediaSession restrictions
    }
  }

  stop(): void {
    this.teardownAdapters();
    this.currentTarget = null;
    this.emit({ status: 'idle', currentTime: 0, duration: 0, errorMessage: undefined });
  }

  destroy(): void {
    this.destroyed = true;
    this.teardownAdapters();
    this.detachVideoListeners();
    this.listeners.clear();
  }
}
