import type * as DashJs from 'dashjs';
import type Hls from 'hls.js';
import type { HlsConfig } from 'hls.js';
import { classifyMediaUrl } from '../media/urlClassifier';
import { hasNativeHost, isAndroidHost, isIosHost, nativePlay, nativePlayerError, setZapHandler, setSubtitleHandler } from '../platform/host';
import { answerNativePlayer, canFindSubtitles } from '../media/onlineSubtitles';
import type { AspectRatioMode, DrmConfig, MediaFormat, PlaybackTarget } from '../types/media';
import {
  DRM_LABELS,
  explainDrmFailure,
  hexToBase64Url,
  KEY_SYSTEM_IDS,
  selectDrmConfig,
} from './drm';
import { startDash } from './engines/dash';
import type { EngineHost } from './engines/host';
import { startHls } from './engines/hls';
import { hlsTwinOfTs, startMpegts, type MpegtsHandle } from './engines/mpegts';
import { isWebRtcSupported, startWhep } from './engines/webrtc';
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
  engineName:
    | 'HLS.js'
    | 'Native HLS'
    | 'dash.js'
    | 'HTML5 Media'
    | 'WebRTC'
    | 'MJPEG'
    | 'Snapshot'
    | 'MPEG-TS'
    | 'Embed'
    | 'None';
  resolution?: string;
  bitrateKbps?: number;
  droppedFrames?: number;
  formatLabel?: string;
  /** Key system in use for protected (DRM) playback, e.g. "Widevine". */
  drmSystem?: string;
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
  private dashPlayer: DashJs.MediaPlayerClass | null = null;
  private rtcPeer: RTCPeerConnection | null = null;
  private mpegtsHandle: MpegtsHandle | null = null;
  private triedHlsTwin = false;
  private listeners = new Set<SnapshotListener>();
  private currentTarget: PlaybackTarget | null = null;
  private externalSubtitles = new Map<string, SubtitleCue[]>();
  private reconnectTimer: number | null = null;
  private autoReconnectEnabled = true;
  private preferLowLatency = false;
  /** Set only by the main player: previews and camera tiles must never open a full-screen player. */
  private onNativeClosed: (() => void) | null = null;
  private onNativeZap: ((zap: string) => void) | null = null;
  private onNativeProgress: ((target: PlaybackTarget, position: number, duration: number) => void) | null = null;
  private nativeHasNext = false;
  private destroyed = false;
  /** While the native player is up, the next stream goes to it whatever its format. */
  private nativeOpen = false;
  /** Incremented on every load/stop so slow async work from a previous stream can bail out. */
  private loadToken = 0;
  private activeDrmLabel: string | undefined;
  private hlsMediaRecoveries = 0;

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
    onNativeClosed?: () => void;
    onNativeZap?: (zap: string) => void;
    onNativeProgress?: (target: PlaybackTarget, position: number, duration: number) => void;
    nativeHasNext?: boolean;
  }): void {
    if (opts.onNativeClosed) this.onNativeClosed = opts.onNativeClosed;
    if (opts.onNativeZap) this.onNativeZap = opts.onNativeZap;
    if (opts.onNativeProgress) this.onNativeProgress = opts.onNativeProgress;
    if (opts.nativeHasNext !== undefined) this.nativeHasNext = opts.nativeHasNext;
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

    const onPause = () => {
      if (!['ended', 'failed', 'reconnecting'].includes(this.snapshot.status)) {
        this.emit({ status: 'paused' });
      }
    };
    // A picture that freezes without an error is treated as a failure after 15 seconds.
    let stall: number | undefined;
    const clearStall = () => window.clearTimeout(stall);
    for (const name of ['playing', 'timeupdate', 'pause', 'ended', 'emptied']) video.addEventListener(name, clearStall);
    this.cleanups.push(() => {
      clearStall();
      for (const name of ['playing', 'timeupdate', 'pause', 'ended', 'emptied']) video.removeEventListener(name, clearStall);
    });

    const onWaiting = () => {
      clearStall();
      if (!video.paused) stall = window.setTimeout(() => this.handlePlaybackFailure('The stream stopped responding.'), 15_000);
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

    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('ended', onEnded);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('durationchange', onTimeUpdate);
    video.addEventListener('error', onError);

    const list = video.textTracks;
    const onTracks = () => this.listTextTracks();
    list?.addEventListener?.('addtrack', onTracks);
    list?.addEventListener?.('removetrack', onTracks);
    this.cleanups.push(() => {
      list?.removeEventListener?.('addtrack', onTracks);
      list?.removeEventListener?.('removetrack', onTracks);
    });

    this.cleanups.push(() => {
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('durationchange', onTimeUpdate);
      video.removeEventListener('error', onError);
    });
  }

  /**
   * Captions the browser found by itself (broadcast captions in HLS, subtitles Safari reads from MP4).
   * hls.js and dash.js list their own subtitle tracks, so only captions are added next to HLS.
   */
  private listTextTracks(): void {
    const found: TrackOption[] = [];
    Array.from(this.videoEl?.textTracks ?? []).forEach((t, i) => {
      const wanted = !this.dashPlayer && (t.kind === 'captions' || (!this.hls && t.kind === 'subtitles'));
      if (wanted) found.push({ id: `txt_${i}`, label: t.label || t.language || `Captions ${found.length + 1}`, language: t.language || undefined });
    });
    const others = this.snapshot.subtitleTracks.filter((t) => !t.id.startsWith('txt_'));
    this.emit({ subtitleTracks: [...others, ...found] });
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
      this.videoEl?.parentElement?.querySelector('[data-dash-captions]')?.remove();
    }
    if (this.mpegtsHandle) {
      this.mpegtsHandle.destroy();
      this.mpegtsHandle = null;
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
      if (typeof this.videoEl.setMediaKeys === 'function') {
        // Release the content decryption module so the next stream starts clean.
        this.videoEl.setMediaKeys(null).catch(() => {});
      }
    }
  }

  async load(target: PlaybackTarget, opts?: { isReconnect?: boolean }): Promise<void> {
    if (this.destroyed) return;
    const token = ++this.loadToken;
    this.teardownAdapters();
    // A subtitle file belongs to the title it was loaded for.
    if (target.id !== this.currentTarget?.id) {
      this.externalSubtitles.clear();
      this.emit({ subtitleTracks: [], currentSubtitleTrackId: 'off', subtitleOffsetSeconds: 0, activeSubtitleText: '' });
    }
    this.currentTarget = target;
    this.activeDrmLabel = undefined;
    this.hlsMediaRecoveries = 0;
    if (!opts?.isReconnect) this.triedHlsTwin = false;

    if (target.preflightError) {
      if (this.nativeOpen) nativePlayerError(target.preflightError);
      this.emit({ status: 'failed', errorMessage: target.preflightError, stats: { engineName: 'None' } });
      return;
    }

    // Protected streams play in the web app, which the native player is covering.
    if (this.nativeOpen && target.drm?.length) {
      nativePlayerError('This channel is protected. Press Back, then choose it from the list.');
      return;
    }

    // Transports a browser cannot open, raw TS, and links carrying custom headers go straight to the wrapper.
    if (
      this.canUseNative(target) &&
      (this.nativeOpen ||
        /^(rtsp|rtsps|rtp|udp|rtmp|rtmps|srt|mms):/i.test(target.streamUrl) ||
        target.streamUrl.includes('|') ||
        target.formatHint === 'mpegts' ||
        // The WebView cannot read subtitles inside a film file; the native player can.
        ((isAndroidHost() || isIosHost()) && (target.kind === 'vod' || target.kind === 'episode')) ||
        /\.(ts|mkv|avi)(\?|$)/i.test(target.streamUrl))
    ) {
      return this.playNative(target);
    }

    // Web players cannot send headers, so the suffix is for the native player alone. currentTarget keeps it.
    target = { ...target, streamUrl: target.streamUrl.split(/\|(?=User-Agent=)/)[0] };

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

    if (format === 'rtsp' || format === 'rtp' || format === 'udp' || format === 'rtmp' || format === 'srt') {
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

    if (
      format === 'm3u_playlist' ||
      format === 'pls_playlist' ||
      format === 'xspf_playlist' ||
      format === 'asx_playlist' ||
      format === 'xmltv'
    ) {
      this.emit({
        status: 'unsupported',
        errorMessage:
          'This URL points to a playlist or guide file rather than a playable media stream. Import it in Source Manager instead.',
        stats: { engineName: 'None', formatLabel: format.toUpperCase() },
      });
      return;
    }

    const isAudioOnly = format === 'mp3' || format === 'aac' || format === 'wav' || format === 'opus' || format === 'flac';

    this.emit({
      status: 'loading',
      currentTime: opts?.isReconnect ? this.snapshot.currentTime : 0,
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
      reconnectAttempt: opts?.isReconnect ? this.snapshot.reconnectAttempt : 0,
      isAudioOnly,
      stats: { engineName: 'None', formatLabel: format.toUpperCase() },
    });

    this.updateMediaSession(target);

    // --- Protected (DRM) content --------------------------------------------------------
    const lowerUrl = target.streamUrl.toLowerCase();
    const isDashStream = format === 'dash' || /\.mpd(\?|$)/.test(lowerUrl);
    const isHlsStream = format === 'hls' || lowerUrl.includes('.m3u8');
    let drm: DrmConfig | undefined;

    if (target.drm && target.drm.length > 0) {
      if (!isDashStream && !isHlsStream) {
        this.emit({
          status: 'unsupported',
          errorMessage:
            'DRM-protected playback needs an MPEG-DASH (.mpd) or HLS (.m3u8) manifest. Progressive files, WebRTC and MJPEG cannot be decrypted here.',
        });
        return;
      }

      const selection = await selectDrmConfig(target.drm);
      if (token !== this.loadToken || this.destroyed) return;

      if (!selection.config) {
        this.emit({ status: 'unsupported', errorMessage: selection.error });
        return;
      }
      drm = selection.config;

      if (drm.system === 'clearkey' && !isDashStream) {
        this.emit({
          status: 'unsupported',
          errorMessage: 'ClearKey is supported for MPEG-DASH streams only.',
        });
        return;
      }
      if (drm.system === 'fairplay' && !isHlsStream) {
        this.emit({
          status: 'unsupported',
          errorMessage: 'FairPlay is supported for HLS streams only.',
        });
        return;
      }
      this.activeDrmLabel = DRM_LABELS[drm.system];
    }

    // Rendered by the player surface (an <img> or an <iframe>), not by a <video> element.
    if (format === 'mjpeg' || format === 'snapshot' || format === 'embed') {
      const name = format === 'mjpeg' ? 'MJPEG' : format === 'snapshot' ? 'Snapshot' : 'Embed';
      this.emit({
        status: 'playing',
        isLive: format !== 'embed' ? true : target.isLive,
        seekable: false,
        stats: { engineName: name, formatLabel: name.toUpperCase() },
      });
      return;
    }

    const video = this.videoEl;
    if (!video) return;

    if (format === 'webrtc') {
      await this.loadWebRtc(target.streamUrl, video);
      return;
    }

    if (format === 'mpegts' || format === 'flv') {
      await this.loadMpegts(target, format, video, token);
      return;
    }

    if (isDashStream) {
      await startDash(this.host, target.streamUrl, video, token, target.resumePositionSeconds, drm);
      return;
    }

    if (isHlsStream) {
      await startHls(this.host, target.streamUrl, video, token, target.resumePositionSeconds, drm);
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
          'The stream didn’t start. Try again, or pick another title.'
        );
      }
    }
  }

  private canUseNative(target: PlaybackTarget): boolean {
    // DRM stays in the WebView, which has the device's content decryption module.
    return Boolean(this.onNativeClosed) && hasNativeHost() && !target.drm?.length;
  }

  private async playNative(target: PlaybackTarget): Promise<void> {
    const token = ++this.loadToken;
    this.teardownAdapters();
    this.nativeOpen = true;
    setZapHandler((to) => this.onNativeZap?.(to));
    setSubtitleHandler((fileId) => void answerNativePlayer(target, fileId));
    this.emit({ status: 'paused', errorMessage: undefined, stats: { engineName: 'None', formatLabel: 'Native' } });
    try {
      const result = await nativePlay({
        url: target.streamUrl,
        title: target.title,
        isLive: target.isLive,
        startSeconds: target.isLive ? undefined : target.resumePositionSeconds,
        hasNext: target.kind === 'episode' && this.nativeHasNext,
        canSearch: canFindSubtitles(target),
      });
      if (token !== this.loadToken) return;
      this.nativeOpen = false;
      if (!target.isLive && result?.positionSeconds && result.positionSeconds > 0) {
        this.emit({
          currentTime: result.positionSeconds,
          ...(result.durationSeconds && result.durationSeconds > 0 ? { duration: result.durationSeconds } : {}),
        });
        // The app is covered while the native player runs, so this is the only chance to save the position.
        if (result.durationSeconds) this.onNativeProgress?.(target, result.positionSeconds, result.durationSeconds);
      }
      if (result?.zap && this.onNativeZap) this.onNativeZap(result.zap);
      else this.onNativeClosed?.();
    } catch (err) {
      if (token === this.loadToken) {
        this.nativeOpen = false;
        this.emit({ status: 'failed', errorMessage: err instanceof Error ? err.message : 'Native playback failed.' });
      }
    }
  }

  /** The narrow view of this engine that the HLS and DASH loaders are given. */
  private readonly host: EngineHost = (() => {
    const engine = this;
    return {
      get snapshot() { return engine.snapshot; },
      get videoEl() { return engine.videoEl; },
      get preferLowLatency() { return engine.preferLowLatency; },
      get drmLabel() { return engine.activeDrmLabel; },
      isCurrent: (token: number) => token === engine.loadToken && !engine.destroyed,
      emit: (patch: Partial<PlaybackSnapshot>) => engine.emit(patch),
      fail: (reason: string, opts?: { retriable?: boolean }) => engine.handlePlaybackFailure(reason, opts),
      externalSubtitleKeys: () => Array.from(engine.externalSubtitles.keys()),
      allowHlsMediaRecovery: () => engine.hlsMediaRecoveries++ < 3,
      setHls: (hls: Hls) => { engine.hls = hls; },
      setDash: (player: DashJs.MediaPlayerClass) => { engine.dashPlayer = player; },
    } satisfies EngineHost;
  })();

  private async loadMpegts(
    target: PlaybackTarget,
    type: 'mpegts' | 'flv',
    video: HTMLVideoElement,
    token: number
  ): Promise<void> {
    this.emit({ stats: { engineName: 'MPEG-TS', formatLabel: type === 'flv' ? 'FLV' : 'MPEG-TS' } });
    try {
      const handle = await startMpegts({
        url: target.streamUrl,
        type,
        isLive: target.isLive,
        video,
        onError: (reason) => {
          if (token !== this.loadToken) return;
          // Many providers also serve the same channel as HLS; try that once before giving up.
          const twin = !this.triedHlsTwin ? hlsTwinOfTs(target.streamUrl) : null;
          if (twin) {
            this.triedHlsTwin = true;
            void this.load({ ...target, streamUrl: twin, formatHint: 'hls' }, { isReconnect: true });
            return;
          }
          this.handlePlaybackFailure(`The stream stopped: ${reason}`);
        },
      });
      if (token !== this.loadToken || this.destroyed) {
        handle.destroy();
        return;
      }
      this.mpegtsHandle = handle;
    } catch (err) {
      if (token !== this.loadToken) return;
      this.handlePlaybackFailure(err instanceof Error ? err.message : 'Could not start the MPEG-TS stream.');
    }
  }

  private async loadWebRtc(url: string, video: HTMLVideoElement): Promise<void> {
    if (!isWebRtcSupported()) {
      this.emit({ status: 'unsupported', errorMessage: 'WebRTC is not supported in this browser.' });
      return;
    }
    this.emit({ stats: { engineName: 'WebRTC', formatLabel: 'WebRTC / WHEP' } });
    try {
      this.rtcPeer = await startWhep(url, {
        onStream: (stream) => {
          video.srcObject = stream;
          video.play().catch(() => this.emit({ status: 'paused' }));
        },
      });
    } catch (err) {
      this.handlePlaybackFailure(
        err instanceof Error ? err.message : 'WebRTC connection failed. Verify WHEP signaling endpoint and CORS.'
      );
    }
  }

  private handlePlaybackFailure(reason: string, opts?: { retriable?: boolean }): void {
    if (this.destroyed || !this.currentTarget) return;
    // Whatever the web engines could not play (CORS, codec, mixed content) gets the native player.
    if (this.canUseNative(this.currentTarget)) {
      void this.playNative(this.currentTarget);
      return;
    }
    // A burst of error events must not stack reconnect timers.
    if (this.snapshot.status === 'reconnecting' && this.reconnectTimer !== null) return;
    const attempt = this.snapshot.reconnectAttempt + 1;
    if (
      opts?.retriable !== false &&
      this.autoReconnectEnabled &&
      attempt <= 3 &&
      !this.destroyed
    ) {
      const delayMs = Math.min(8000, attempt * 2000);
      // A movie or episode carries on from where it stopped.
      const at = this.snapshot.currentTime;
      if (!this.currentTarget.isLive && at > 3) {
        this.currentTarget = { ...this.currentTarget, resumePositionSeconds: at };
      }
      this.emit({
        status: 'reconnecting',
        reconnectAttempt: attempt,
        errorMessage: `${reason} Reconnecting (${attempt}/3)...`,
      });
      this.reconnectTimer = window.setTimeout(() => {
        if (this.currentTarget && !this.destroyed) {
          void this.load(this.currentTarget, { isReconnect: true });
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
    const at = this.snapshot.currentTime;
    const target = !this.currentTarget.isLive && at > 3
      ? { ...this.currentTarget, resumePositionSeconds: at }
      : this.currentTarget;
    this.emit({ reconnectAttempt: 0 });
    await this.load(target);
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
    const label = trackId === 'off' ? 'off' : this.snapshot.audioTracks.find((t) => t.id === trackId)?.label;
    try { if (label) localStorage.setItem('tvmate.audio', label); } catch { /* storage is optional */ }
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

  /** The loaded-file caption that belongs on screen at this moment. */
  private cueNow(trackId: string): string {
    const cues = this.externalSubtitles.get(trackId);
    return cues ? findActiveCueText(cues, this.videoEl?.currentTime || 0, this.snapshot.subtitleOffsetSeconds) : '';
  }

  setSubtitleTrack(trackId: string): void {
    const label = trackId === 'off' ? 'off' : this.snapshot.subtitleTracks.find((t) => t.id === trackId)?.label;
    try { if (label && !trackId.startsWith('ext_')) localStorage.setItem('tvmate.subtitle', label); } catch { /* storage is optional */ }
    Array.from(this.videoEl?.textTracks ?? []).forEach((t, i) => {
      if (!this.hls && !this.dashPlayer) t.mode = trackId === `txt_${i}` ? 'showing' : 'disabled';
      else if (t.kind === 'captions') t.mode = trackId === `txt_${i}` ? 'showing' : 'disabled';
    });
    if (this.dashPlayer) {
      const on = trackId.startsWith('dash_sub_');
      if (on) this.dashPlayer.setTextTrack(Number(trackId.slice('dash_sub_'.length)));
      this.dashPlayer.enableText(on);
    }
    if (this.hls) {
      if (trackId.startsWith('hls_sub_')) {
        this.hls.subtitleTrack = Number(trackId.replace('hls_sub_', ''));
        this.hls.subtitleDisplay = true;
      } else {
        this.hls.subtitleTrack = -1;
        this.hls.subtitleDisplay = false;
      }
    }
    this.emit({ currentSubtitleTrackId: trackId, activeSubtitleText: this.cueNow(trackId) });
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
    // Built-in captions would draw on top of the loaded ones, and a paused film gets no time updates.
    this.setSubtitleTrack(id);
    return cues.length;
  }

  adjustSubtitleSync(deltaSeconds: number): void {
    const next = Math.round((this.snapshot.subtitleOffsetSeconds + deltaSeconds) * 10) / 10;
    this.emit({ subtitleOffsetSeconds: next });
    this.emit({ activeSubtitleText: this.cueNow(this.snapshot.currentSubtitleTrackId) });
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
        artist: target.subtitle || (target.isLive ? 'Live TV' : 'TVMate'),
        album: 'TVMate',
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
    this.nativeOpen = false;
    this.loadToken++;
    this.teardownAdapters();
    this.currentTarget = null;
    this.emit({ status: 'idle', currentTime: 0, duration: 0, errorMessage: undefined });
  }

  destroy(): void {
    this.destroyed = true;
    this.loadToken++;
    this.teardownAdapters();
    this.detachVideoListeners();
    this.listeners.clear();
  }
}
