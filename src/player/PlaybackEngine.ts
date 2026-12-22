import type * as DashJs from 'dashjs';
import type Hls from 'hls.js';
import type { HlsConfig } from 'hls.js';
import { classifyMediaUrl } from '../media/urlClassifier';
import { redactUrl } from '../security/cryptoVault';
import type { AspectRatioMode, DrmConfig, MediaFormat, PlaybackTarget } from '../types/media';
import {
  DRM_LABELS,
  explainDrmFailure,
  hexToBase64Url,
  KEY_SYSTEM_IDS,
  selectDrmConfig,
} from './drm';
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
  private destroyed = false;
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

    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('ended', onEnded);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('durationchange', onTimeUpdate);
    video.addEventListener('error', onError);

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
    this.currentTarget = target;
    this.activeDrmLabel = undefined;
    this.hlsMediaRecoveries = 0;
    if (!opts?.isReconnect) this.triedHlsTwin = false;

    if (target.preflightError) {
      this.emit({ status: 'failed', errorMessage: target.preflightError, stats: { engineName: 'None' } });
      return;
    }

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
      await this.loadDash(target.streamUrl, video, token, target.resumePositionSeconds, drm);
      return;
    }

    if (isHlsStream) {
      await this.loadHls(target.streamUrl, video, token, target.resumePositionSeconds, drm);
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

  private async loadHls(
    url: string,
    video: HTMLVideoElement,
    token: number,
    resumeAt?: number,
    drm?: DrmConfig
  ): Promise<void> {
    let HlsCtor: typeof Hls;
    try {
      HlsCtor = (await import('hls.js')).default;
    } catch {
      if (token === this.loadToken) {
        this.handlePlaybackFailure('The HLS player could not be loaded. Check your connection and try again.');
      }
      return;
    }
    if (token !== this.loadToken || this.destroyed) return;

    if (HlsCtor.isSupported()) {
      const config: Partial<HlsConfig> = {
        enableWorker: true,
        lowLatencyMode: this.preferLowLatency,
        backBufferLength: 60,
        startPosition: resumeAt && resumeAt > 3 ? resumeAt : -1,
      };

      if (drm) {
        const keySystem = KEY_SYSTEM_IDS[drm.system];
        const headers = drm.licenseHeaders ?? {};
        config.emeEnabled = true;
        config.drmSystems = {
          [keySystem]: {
            licenseUrl: drm.licenseServerUrl ?? '',
            ...(drm.certificateUrl ? { serverCertificateUrl: drm.certificateUrl } : {}),
          },
        } as unknown as HlsConfig['drmSystems'];
        config.licenseXhrSetup = (xhr, licenseUrl) => {
          if (xhr.readyState === 0) xhr.open('POST', licenseUrl, true);
          for (const [name, value] of Object.entries(headers)) {
            xhr.setRequestHeader(name, value);
          }
        };
      }

      const hls = new HlsCtor(config);
      this.hls = hls;
      this.emit({
        stats: { engineName: 'HLS.js', formatLabel: 'HLS', drmSystem: this.activeDrmLabel },
      });

      hls.loadSource(url);
      hls.attachMedia(video);

      hls.on(HlsCtor.Events.MANIFEST_PARSED, (_evt, data) => {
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

      // A finished playlist (#EXT-X-ENDLIST) is on-demand content: allow seeking and resume.
      hls.on(HlsCtor.Events.LEVEL_LOADED, (_evt, data) => {
        if (!data.details.live && this.snapshot.isLive) {
          this.emit({ isLive: false, seekable: true });
        }
      });

      hls.on(HlsCtor.Events.LEVEL_SWITCHED, (_evt, data) => {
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

      hls.on(HlsCtor.Events.ERROR, (_evt, data) => {
        if (!data.fatal) return;
        if (data.type === HlsCtor.ErrorTypes.KEY_SYSTEM_ERROR) {
          const detail = `${data.details}${data.error?.message ? `: ${data.error.message}` : ''}`;
          this.handlePlaybackFailure(explainDrmFailure(`DRM error (${detail}).`), { retriable: false });
        } else if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR) {
          this.handlePlaybackFailure('HLS network error while fetching stream segments.');
        } else if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) {
          // Try to recover a few times; a stream that keeps failing decode will never recover.
          if (this.hlsMediaRecoveries < 3) {
            this.hlsMediaRecoveries++;
            hls.recoverMediaError();
          } else {
            this.handlePlaybackFailure('The stream keeps failing to decode (unsupported codec or corrupt data).');
          }
        } else {
          this.handlePlaybackFailure(`Fatal HLS error: ${data.details}`);
        }
      });
      return;
    }

    // Native HLS fallback (Safari / iOS without MSE)
    if (drm) {
      this.emit({
        status: 'unsupported',
        errorMessage:
          'Protected HLS needs Media Source Extensions, which this browser does not provide for HLS playback.',
      });
      return;
    }

    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      this.emit({ stats: { engineName: 'Native HLS', formatLabel: 'HLS' } });
      video.src = url;
      if (resumeAt && resumeAt > 3) {
        video.addEventListener(
          'loadedmetadata',
          () => {
            if (this.videoEl && resumeAt < this.videoEl.duration - 5) {
              this.videoEl.currentTime = resumeAt;
            }
          },
          { once: true }
        );
      }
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

  private buildDashProtectionData(drm: DrmConfig): Record<string, Record<string, unknown>> {
    const keySystem = KEY_SYSTEM_IDS[drm.system];
    const data: Record<string, unknown> = { priority: 0 };

    if (drm.licenseServerUrl) data.serverURL = drm.licenseServerUrl;
    if (drm.licenseHeaders) data.httpRequestHeaders = drm.licenseHeaders;
    if (drm.certificateUrl) data.certUrls = [drm.certificateUrl];

    if (drm.system === 'clearkey' && drm.clearKeys) {
      const keys: Record<string, string> = {};
      for (const [kid, key] of Object.entries(drm.clearKeys)) {
        keys[hexToBase64Url(kid)] = hexToBase64Url(key);
      }
      data.clearkeys = keys;
    }

    return { [keySystem]: data };
  }

  private async loadDash(
    url: string,
    video: HTMLVideoElement,
    token: number,
    resumeAt?: number,
    drm?: DrmConfig
  ): Promise<void> {
    try {
      const dashjs = await import('dashjs');
      if (token !== this.loadToken || this.destroyed) return;

      const player = dashjs.MediaPlayer().create();
      this.dashPlayer = player;
      this.emit({
        stats: { engineName: 'dash.js', formatLabel: 'MPEG-DASH', drmSystem: this.activeDrmLabel },
      });

      if (drm) {
        player.setProtectionData(
          this.buildDashProtectionData(drm) as unknown as Parameters<typeof player.setProtectionData>[0]
        );
      }

      player.initialize();
      player.attachView(video);
      player.setAutoPlay(true);
      player.attachSource(url, resumeAt && resumeAt > 3 ? resumeAt : undefined);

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
        if (!player.isDynamic() && this.snapshot.isLive) {
          this.emit({ isLive: false, seekable: true });
        }
      });

      if (drm) {
        player.on(dashjs.MediaPlayer.events.KEY_ERROR, (e) => {
          const err = (e as { error?: { message?: string; code?: number } }).error;
          this.handlePlaybackFailure(explainDrmFailure(err?.message || 'The license request failed.'), {
            retriable: false,
          });
        });
        player.on(dashjs.MediaPlayer.events.LICENSE_REQUEST_COMPLETE, (e) => {
          const err = (e as { error?: { message?: string } }).error;
          if (err) {
            this.handlePlaybackFailure(explainDrmFailure(err.message || 'The license request failed.'), {
              retriable: false,
            });
          }
        });
      }

      player.on(dashjs.MediaPlayer.events.ERROR, (e) => {
        const err = (e as { error?: { message?: string; code?: number } }).error;
        const msg = err?.message || 'MPEG-DASH playback error';
        this.handlePlaybackFailure(drm ? explainDrmFailure(msg) : msg);
      });
    } catch (err) {
      this.handlePlaybackFailure(err instanceof Error ? err.message : 'Failed to initialize MPEG-DASH engine.');
    }
  }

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
    // A burst of error events must not stack reconnect timers.
    if (this.snapshot.status === 'reconnecting' && this.reconnectTimer !== null) return;
    const attempt = this.snapshot.reconnectAttempt + 1;
    if (
      opts?.retriable !== false &&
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
