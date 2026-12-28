import {
  AlertTriangle,
  ArrowLeft,
  Captions,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Heart,
  Info,
  Keyboard,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  Ratio,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Settings2,
  ShieldCheck,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PlaybackEngine, type PlaybackSnapshot } from '../../player/PlaybackEngine';
import { hasNativeHost } from '../../platform/host';
import { CaptureError, captureFromImage, captureFromVideo } from '../../recording/capture';
import { LiveImage, type LiveImageHandle } from '../media/LiveImage';
import { RecordButton } from '../recording/RecordButton';
import { redactUrl } from '../../security/cryptoVault';
import type { AspectRatioMode } from '../../types/media';

function formatTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return '00:00';
  const total = Math.floor(secs);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const PlayerOverlay: React.FC = () => {
  const {
    activePlayback,
    closePlayer,
    playMedia,
    channels,
    series,
    settings,
    recordPlaybackProgress,
    toggleFavorite,
    isFavorite,
    parentalUnlocked,
  } = useApp();
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const liveImageRef = useRef<LiveImageHandle | null>(null);
  const [imageCors, setImageCors] = useState(false);
  const engineRef = useRef<PlaybackEngine | null>(null);
  const subFileInputRef = useRef<HTMLInputElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const [snap, setSnap] = useState<PlaybackSnapshot | null>(null);
  const [hudVisible, setHudVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeDrawer, setActiveDrawer] = useState<
    null | 'tracks' | 'quality' | 'speed' | 'aspect' | 'stats' | 'shortcuts'
  >(null);
  const [subLoadMsg, setSubLoadMsg] = useState('');

  const snapRef = useRef<PlaybackSnapshot | null>(null);
  snapRef.current = snap;

  // One engine for the lifetime of the overlay.
  useEffect(() => {
    const engine = new PlaybackEngine();
    engineRef.current = engine;
    const unsub = engine.subscribe(setSnap);
    return () => {
      unsub();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // Apply settings without tearing the engine (and the current stream) down.
  useEffect(() => {
    engineRef.current?.configure({
      autoReconnect: settings.autoReconnect,
      preferLowLatency: settings.preferLowLatencyHls,
    });
  }, [settings.autoReconnect, settings.preferLowLatencyHls]);

  // Load the target, and release every network/decoder resource when playback is closed.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (!activePlayback) {
      engine.stop();
      return;
    }
    engine.configure({
      onNativeClosed: closePlayer,
      aspectRatio: settings.defaultAspectRatio,
      playbackRate: settings.defaultPlaybackSpeed,
    });
    if (videoRef.current) engine.attachVideoElement(videoRef.current);
    void engine.load(activePlayback);
    setActiveDrawer(null);
    setSubLoadMsg('');
    // Settings are read once per stream on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlayback]);

  // Persist watch progress every 5s. Reads the latest snapshot from a ref so the timer is not reset
  // by the several playback updates per second. Also saves when the tab is hidden or closed.
  useEffect(() => {
    if (!activePlayback) return;
    const save = () => {
      const s = snapRef.current;
      if (s && !s.isLive && s.currentTime > 3 && s.duration > 0) {
        void recordPlaybackProgress(activePlayback, s.currentTime, s.duration);
      }
    };
    const id = window.setInterval(() => {
      if (snapRef.current?.status === 'playing') save();
    }, 5000);
    const onHide = () => {
      if (document.visibilityState === 'hidden') save();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', save);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', save);
    };
  }, [activePlayback, recordPlaybackProgress]);

  // Auto-hide HUD during uninterrupted playback
  const bumpHud = () => {
    setHudVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (!activeDrawer && snap?.status === 'playing') {
        setHudVisible(false);
      }
    }, 3200);
  };

  useEffect(() => {
    // Video is landscape: hold the screen that way for as long as full screen lasts.
    // Browsers without orientation lock (iPhone, desktop) reject or lack it, which is fine.
    const onFsChange = () => {
      const full = Boolean(document.fullscreenElement);
      setIsFullscreen(full);
      const orientation = window.screen?.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
      if (full) void orientation?.lock?.('landscape').catch(() => {});
      else orientation?.unlock?.();
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // On touch screens, opening the player goes straight to real full screen (and so to landscape).
  const open = Boolean(activePlayback);
  useEffect(() => {
    if (!open) return;
    if (!hasNativeHost() && window.matchMedia?.('(pointer: coarse)').matches && !document.fullscreenElement) {
      void containerRef.current?.requestFullscreen?.().catch(() => {});
    }
    // Closing removes the full screen element, and that change never reaches the document listener.
    return () => {
      setIsFullscreen(false);
      window.screen?.orientation?.unlock?.();
    };
  }, [open]);

  // Prev / Next navigation for Live channels & Series episodes
  const adjacentTargets = useMemo(() => {
    if (!activePlayback) return { prev: null, next: null };
    if (activePlayback.kind === 'channel') {
      const zappable = channels.filter(
        (c) =>
          c.id === activePlayback.id ||
          (!settings.hiddenGroups.includes(c.group) &&
            (parentalUnlocked || !settings.parentalPinHash ||
              !(c.locked || settings.lockedChannelIds.includes(c.id) || settings.lockedGroups.includes(c.group))))
      );
      const idx = zappable.findIndex((c) => c.id === activePlayback.id);
      if (idx === -1) return { prev: null, next: null };
      const prevCh = idx > 0 ? zappable[idx - 1] : null;
      const nextCh = idx < zappable.length - 1 ? zappable[idx + 1] : null;
      return {
        prev: prevCh
          ? {
              id: prevCh.id,
              kind: 'channel' as const,
              sourceId: prevCh.sourceId,
              title: prevCh.name,
              subtitle: prevCh.group,
              streamUrl: prevCh.streamUrl,
              formatHint: prevCh.formatHint,
              poster: prevCh.logo,
              isLive: true,
              supportsTimeshift: prevCh.supportsCatchup,
              epgId: prevCh.epgId,
              channelNumber: prevCh.number,
            }
          : null,
        next: nextCh
          ? {
              id: nextCh.id,
              kind: 'channel' as const,
              sourceId: nextCh.sourceId,
              title: nextCh.name,
              subtitle: nextCh.group,
              streamUrl: nextCh.streamUrl,
              formatHint: nextCh.formatHint,
              poster: nextCh.logo,
              isLive: true,
              supportsTimeshift: nextCh.supportsCatchup,
              epgId: nextCh.epgId,
              channelNumber: nextCh.number,
            }
          : null,
      };
    }

    if (activePlayback.kind === 'episode' && activePlayback.seriesId) {
      const s = series.find((x) => x.id === activePlayback.seriesId);
      if (!s) return { prev: null, next: null };
      const allEps = s.seasons.flatMap((sn) => sn.episodes);
      const idx = allEps.findIndex((ep) => ep.id === activePlayback.id);
      if (idx === -1) return { prev: null, next: null };
      const prevEp = idx > 0 ? allEps[idx - 1] : null;
      const nextEp = idx < allEps.length - 1 ? allEps[idx + 1] : null;
      const toTarget = (ep: (typeof allEps)[number]) => ({
        id: ep.id,
        kind: 'episode' as const,
        sourceId: s.sourceId,
        title: `${s.title} — S${ep.seasonNumber}E${ep.episodeNumber}`,
        subtitle: ep.title,
        streamUrl: ep.streamUrl,
        formatHint: ep.formatHint,
        poster: ep.thumbnail || s.poster,
        isLive: false,
        seriesId: s.id,
        seasonNumber: ep.seasonNumber,
        episodeNumber: ep.episodeNumber,
      });
      return {
        prev: prevEp ? toTarget(prevEp) : null,
        next: nextEp ? toTarget(nextEp) : null,
      };
    }
    return { prev: null, next: null };
  }, [activePlayback, channels, series, settings, parentalUnlocked]);

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  // Keyboard shortcuts (VLC philosophy)
  useEffect(() => {
    if (!activePlayback) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      bumpHud();
      const engine = engineRef.current;
      if (!engine) return;

      switch (e.key.toLowerCase()) {
        case ' ':
        case 'k':
          e.preventDefault();
          engine.togglePlayPause();
          break;
        case 'm':
          e.preventDefault();
          engine.toggleMute();
          break;
        case 'f':
          e.preventDefault();
          void toggleFullscreen();
          break;
        case 'p':
          e.preventDefault();
          void engine.togglePictureInPicture();
          break;
        case 'arrowleft':
          e.preventDefault();
          engine.seekRelative(-10);
          break;
        case 'arrowright':
          e.preventDefault();
          engine.seekRelative(10);
          break;
        case 'arrowup':
          e.preventDefault();
          engine.setVolume((snap?.volume ?? 1) + 0.1);
          break;
        case 'arrowdown':
          e.preventDefault();
          engine.setVolume((snap?.volume ?? 1) - 0.1);
          break;
        case 'escape':
          if (activeDrawer) {
            setActiveDrawer(null);
          } else if (!document.fullscreenElement) {
            if (snap && !snap.isLive && snap.currentTime > 3) {
              void recordPlaybackProgress(activePlayback, snap.currentTime, snap.duration);
            }
            closePlayer();
          }
          break;
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!activePlayback) return null;

  const favKind =
    activePlayback.kind === 'channel' || activePlayback.kind === 'vod' || activePlayback.kind === 'camera'
      ? activePlayback.kind
      : null;
  const favorited = favKind ? isFavorite(favKind, activePlayback.id) : false;

  const aspectClass = (() => {
    switch (snap?.aspectRatio) {
      case 'fill':
        return 'h-full w-full object-fill';
      case 'cover':
        return 'h-full w-full object-cover';
      case '16:9':
        return 'aspect-video max-h-full max-w-full object-fill';
      case '4:3':
        return 'aspect-[4/3] max-h-full max-w-full object-fill';
      case '21:9':
        return 'aspect-[21/9] max-h-full max-w-full object-fill';
      default:
        return 'h-full w-full object-contain';
    }
  })();

  const handleSubtitleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !engineRef.current) return;
    try {
      const text = await file.text();
      const count = engineRef.current.loadExternalSubtitle(file.name, text);
      setSubLoadMsg(`Loaded ${count} cues from ${file.name}`);
    } catch (err) {
      setSubLoadMsg(err instanceof Error ? err.message : 'Invalid subtitle file');
    }
    e.target.value = '';
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={bumpHud}
      onTouchStart={(e) => {
        bumpHud();
        const t = e.touches[0];
        swipeStart.current = (e.target as HTMLElement).closest('video') ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchEnd={(e) => {
        const from = swipeStart.current;
        swipeStart.current = null;
        if (!from || activePlayback.kind !== 'channel') return;
        const dy = e.changedTouches[0].clientY - from.y;
        if (Math.abs(dy) < 70 || Math.abs(dy) < Math.abs(e.changedTouches[0].clientX - from.x) * 1.5) return;
        const to = dy < 0 ? adjacentTargets.next : adjacentTargets.prev;
        if (to) playMedia(to);
      }}
      data-force-dark="true"
      data-tv-player
      className="safe-overlay touch-none fixed inset-0 z-50 flex flex-col bg-black text-label select-none"
    >
      {/* Hidden external subtitle file picker */}
      <input
        ref={subFileInputRef}
        type="file"
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        onChange={handleSubtitleFile}
        className="hidden"
      />

      {/* Video Surface */}
      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden bg-black"
        onClick={() => {
          bumpHud();
          if (activeDrawer) setActiveDrawer(null);
        }}
        onDoubleClick={() => void toggleFullscreen()}
      >
        {snap?.stats.engineName === 'Embed' ? (
          <iframe
            src={activePlayback.streamUrl}
            title={activePlayback.title}
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
            className="h-full w-full border-0"
          />
        ) : snap?.stats.engineName === 'MJPEG' || snap?.stats.engineName === 'Snapshot' ? (
          <LiveImage
            ref={liveImageRef}
            src={activePlayback.streamUrl}
            alt={activePlayback.title}
            mode={snap.stats.engineName === 'MJPEG' ? 'mjpeg' : 'snapshot'}
            cors={imageCors}
            className={aspectClass}
          />
        ) : (
          <video
            ref={videoRef}
            playsInline
            className={aspectClass}
          />
        )}

        {/* Audio-only deliberate visual state */}
        {snap?.isAudioOnly && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-canvas p-6 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-white/10 bg-surface">
              <Volume2 className="h-9 w-9 text-accent-text" />
            </div>
            <p className="mt-4 text-lg font-semibold text-label">{activePlayback.title}</p>
            <p className="mt-1 text-xs text-label-2">
              Audio Stream · {snap.stats.formatLabel || 'Audio'}
            </p>
          </div>
        )}

        {/* Active External Subtitle Overlay */}
        {snap?.activeSubtitleText && (
          <div className="pointer-events-none absolute bottom-24 left-1/2 z-20 max-w-2xl -translate-x-1/2 px-4 text-center">
            <span className="inline-block whitespace-pre-line rounded bg-black/80 px-3 py-1.5 text-base font-medium leading-snug text-white shadow-lg sm:text-lg">
              {snap.activeSubtitleText}
            </span>
          </div>
        )}

        {/* Deliberate Playback State Overlays (Never an empty black rectangle) */}
        {(snap?.status === 'loading' || snap?.status === 'buffering' || snap?.status === 'reconnecting') && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/45 p-6 text-center">
            <Loader2 className="h-9 w-9 animate-spin text-accent-text" />
            <p className="mt-3 text-sm font-medium text-label">
              {snap.status === 'reconnecting'
                ? 'Reconnecting…'
                : snap.status === 'buffering'
                ? 'Loading…'
                : `Connecting to ${activePlayback.title}...`}
            </p>
          </div>
        )}

        {(snap?.status === 'failed' ||
          snap?.status === 'unsupported' ||
          snap?.status === 'gateway_required') && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-canvas/95 p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10">
              <AlertTriangle className="h-6 w-6 text-amber-400" />
            </div>
            <h3 className="mt-4 text-lg font-semibold text-label">This channel isn’t responding</h3>
            {(activePlayback.kind !== 'channel' || activePlayback.preflightError) && <p className="mt-2 max-w-md text-sm text-label-2">{snap.errorMessage}</p>}
            <div className="mt-5 flex items-center gap-3">
              {!(snap.status === 'unsupported' && activePlayback.drm?.length) && (
                <button
                  type="button"
                  onClick={() => void engineRef.current?.retry()}
                  className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white hover:bg-accent-pressed"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Try again</span>
                </button>
              )}
              {activePlayback.kind === 'channel' && adjacentTargets.next && (
                <button type="button" onClick={() => playMedia(adjacentTargets.next!)} className="rounded-lg border border-white/15 bg-surface px-4 py-2 text-xs font-medium text-label">
                  Next channel
                </button>
              )}
              <button
                type="button"
                onClick={closePlayer}
                className="rounded-lg border border-white/15 bg-surface px-4 py-2 text-xs font-medium text-label hover:bg-elevated"
              >
                Back
              </button>
            </div>
          </div>
        )}

        {snap?.status === 'ended' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 p-6 text-center">
            <p className="text-lg font-semibold text-label">Playback Ended</p>
            <div className="mt-4 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.seekTo(0);
                  engineRef.current?.togglePlayPause();
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-elevated px-4 py-2 text-xs font-medium text-white hover:bg-hover"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Replay</span>
              </button>
              {adjacentTargets.next && (
                <button
                  type="button"
                  onClick={() => playMedia(adjacentTargets.next!)}
                  className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white hover:bg-accent-pressed"
                >
                  <span>Next Episode</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Top HUD */}
      <div
        className={`absolute left-0 right-0 top-0 z-30 flex items-center justify-between gap-4 bg-gradient-to-b from-black/90 via-black/60 to-transparent px-4 py-3.5 transition-opacity duration-200 lg:px-6 ${
          hudVisible || snap?.status === 'paused' ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (snap && !snap.isLive && snap.currentTime > 3) {
                void recordPlaybackProgress(activePlayback, snap.currentTime, snap.duration);
              }
              closePlayer();
            }}
            aria-label="Back to library"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-black/50 text-white hover:bg-white/15"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {activePlayback.channelNumber !== undefined && (
                <span className="font-[var(--font-mono)] text-xs text-label-2 tabular-nums">
                  CH {activePlayback.channelNumber}
                </span>
              )}
              <h2 className="truncate text-sm font-semibold text-white sm:text-base">
                {activePlayback.title}
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-label-2">
              {activePlayback.isLive && (
                <span className="inline-flex items-center gap-1 font-medium text-red-400">
                  <Radio className="h-3 w-3" />
                  LIVE
                </span>
              )}
              {activePlayback.subtitle && (
                <span className="truncate">{activePlayback.subtitle}</span>
              )}
              {snap?.stats.drmSystem && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    {snap.stats.drmSystem}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {favKind && (
            <button
              type="button"
              onClick={() =>
                void toggleFavorite({
                  itemId: activePlayback.id,
                  kind: favKind,
                  sourceId: activePlayback.sourceId,
                  title: activePlayback.title,
                  subtitle: activePlayback.subtitle,
                  image: activePlayback.poster,
                })
              }
              aria-label="Toggle favorite"
              className="flex h-10 w-10 items-center justify-center rounded-lg bg-black/50 text-white hover:bg-white/15"
            >
              <Heart className={`h-4 w-4 ${favorited ? 'fill-amber-400 text-amber-400' : ''}`} />
            </button>
          )}

          <RecordButton
            tone="overlay"
            title={activePlayback.title}
            sourceKind={activePlayback.kind === 'camera' ? 'camera' : activePlayback.kind === 'channel' ? 'channel' : 'direct'}
            sourceId={activePlayback.kind === 'camera' || activePlayback.kind === 'channel' ? activePlayback.id : undefined}
            sourceLabel={activePlayback.title}
            unavailableReason={
              snap?.stats.engineName === 'Embed'
                ? 'Embedded players cannot be recorded.'
                : activePlayback.drm?.length
                  ? 'Protected (DRM) video cannot be recorded.'
                  : snap?.status === 'gateway_required' || snap?.status === 'failed' || snap?.status === 'unsupported'
                    ? 'Nothing is playing to record.'
                    : undefined
            }
            getCapture={async () => {
              const engine = snap?.stats.engineName;
              if (engine === 'MJPEG' || engine === 'Snapshot') {
                setImageCors(true);
                const started = Date.now();
                while (Date.now() - started < 6000) {
                  const el = liveImageRef.current?.element();
                  if (el && el.crossOrigin === 'anonymous' && el.complete && el.naturalWidth > 0) return captureFromImage(el);
                  await new Promise((r) => setTimeout(r, 150));
                }
                setImageCors(false);
                throw new CaptureError('tainted', 'This camera does not allow its picture to be recorded. Its server must send CORS headers (Access-Control-Allow-Origin). A gateway such as go2rtc can add them.');
              }
              if (!videoRef.current) throw new CaptureError('no_video', 'Nothing is playing yet.');
              return captureFromVideo(videoRef.current);
            }}
          />

          <button
            type="button"
            onClick={() => setActiveDrawer(activeDrawer === 'stats' ? null : 'stats')}
            aria-label="Stream technical info"
            className="flex h-10 w-10 items-center justify-center rounded-lg bg-black/50 text-white hover:bg-white/15"
          >
            <Info className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setActiveDrawer(activeDrawer === 'shortcuts' ? null : 'shortcuts')}
            aria-label="Keyboard shortcuts"
            className="hidden sm:flex h-10 w-10 items-center justify-center rounded-lg bg-black/50 text-white hover:bg-white/15"
          >
            <Keyboard className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Contextual VLC Control Drawers */}
      {activeDrawer && (
        <div
          className="absolute bottom-24 right-4 z-40 max-h-[calc(100dvh-7rem)] overflow-y-auto w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-white/15 bg-surface/95 p-4 shadow-2xl backdrop-blur-md lg:right-6"
          onClick={(e) => e.stopPropagation()}
        >
          {activeDrawer === 'quality' && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-label-2">Video Quality</p>
              {snap && snap.qualities.length > 0 ? (
                <div className="max-h-56 space-y-1 overflow-y-auto">
                  {snap.qualities.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        engineRef.current?.setQuality(q.id);
                        setActiveDrawer(null);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-xs ${
                        snap.currentQualityId === q.id
                          ? 'bg-accent text-white'
                          : 'text-label hover:bg-white/5'
                      }`}
                    >
                      <span>{q.label}</span>
                      {q.bitrateKbps && (
                        <span className="font-[var(--font-mono)] text-[11px] opacity-80 tabular-nums">
                          {q.bitrateKbps} kbps
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-label-3">
                  Single-rendition stream (no alternate ABR levels exposed by source).
                </p>
              )}
            </div>
          )}

          {activeDrawer === 'tracks' && (
            <div className="space-y-4">
              <div>
                <p className="mb-1.5 text-xs font-semibold text-label-2">Audio Tracks</p>
                {snap && snap.audioTracks.length > 0 ? (
                  <div className="space-y-1">
                    {snap.audioTracks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => engineRef.current?.setAudioTrack(t.id)}
                        className={`flex w-full items-center justify-between rounded-md px-3 py-1.5 text-xs ${
                          snap.currentAudioTrackId === t.id
                            ? 'bg-accent text-white'
                            : 'text-label hover:bg-white/5'
                        }`}
                      >
                        <span>{t.label}</span>
                        {t.language && <span className="opacity-75">{t.language}</span>}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-label-3">Default audio track active.</p>
                )}
              </div>

              <div className="border-t border-white/[0.08] pt-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <p className="text-xs font-semibold text-label-2">Subtitles</p>
                  <button
                    type="button"
                    onClick={() => subFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-accent-text hover:underline"
                  >
                    <Upload className="h-3 w-3" />
                    Load .SRT / .VTT
                  </button>
                </div>

                <div className="max-h-36 space-y-1 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.setSubtitleTrack('off')}
                    className={`flex w-full rounded-md px-3 py-1.5 text-xs ${
                      snap?.currentSubtitleTrackId === 'off'
                        ? 'bg-accent text-white'
                        : 'text-label hover:bg-white/5'
                    }`}
                  >
                    Off
                  </button>
                  {snap?.subtitleTracks.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => engineRef.current?.setSubtitleTrack(sub.id)}
                      className={`flex w-full items-center justify-between rounded-md px-3 py-1.5 text-xs ${
                        snap.currentSubtitleTrackId === sub.id
                          ? 'bg-accent text-white'
                          : 'text-label hover:bg-white/5'
                      }`}
                    >
                      <span className="truncate">{sub.label}</span>
                      {sub.isExternal && <span className="text-[11px] opacity-75">External</span>}
                    </button>
                  ))}
                </div>

                {subLoadMsg && <p className="mt-1.5 text-[11px] text-label-2">{subLoadMsg}</p>}

                {/* Subtitle Sync Controls */}
                {snap && snap.currentSubtitleTrackId !== 'off' && (
                  <div className="mt-3 flex items-center justify-between rounded-md border border-white/10 bg-canvas px-2.5 py-1.5 text-xs">
                    <span className="text-label-2">Sync Offset</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => engineRef.current?.adjustSubtitleSync(-0.5)}
                        className="rounded bg-elevated px-2 py-0.5 text-white hover:bg-hover"
                      >
                        -0.5s
                      </button>
                      <span className="w-12 text-center font-[var(--font-mono)] tabular-nums">
                        {snap.subtitleOffsetSeconds > 0 ? `+${snap.subtitleOffsetSeconds}` : snap.subtitleOffsetSeconds}s
                      </span>
                      <button
                        type="button"
                        onClick={() => engineRef.current?.adjustSubtitleSync(0.5)}
                        className="rounded bg-elevated px-2 py-0.5 text-white hover:bg-hover"
                      >
                        +0.5s
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeDrawer === 'speed' && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-label-2">Playback Speed</p>
              {activePlayback.isLive ? (
                <p className="text-xs text-label-3">
                  Speed adjustment is disabled during live broadcast playback.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-1.5">
                  {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => {
                        engineRef.current?.setPlaybackRate(rate);
                        setActiveDrawer(null);
                      }}
                      className={`rounded-md py-2 font-[var(--font-mono)] text-xs tabular-nums ${
                        snap?.playbackRate === rate
                          ? 'bg-accent text-white'
                          : 'bg-elevated text-label hover:bg-hover'
                      }`}
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeDrawer === 'aspect' && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-label-2">Aspect Ratio & Crop</p>
              <div className="grid grid-cols-3 gap-1.5">
                {(['fit', 'fill', 'cover', '16:9', '4:3', '21:9'] as AspectRatioMode[]).map(
                  (mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        engineRef.current?.setAspectRatio(mode);
                        setActiveDrawer(null);
                      }}
                      className={`rounded-md py-2 text-xs uppercase ${
                        snap?.aspectRatio === mode
                          ? 'bg-accent text-white'
                          : 'bg-elevated text-label hover:bg-hover'
                      }`}
                    >
                      {mode}
                    </button>
                  )
                )}
              </div>
            </div>
          )}

          {activeDrawer === 'stats' && (
            <div className="space-y-2 text-xs">
              <p className="font-semibold text-label-2">Playback Diagnostics</p>
              <div className="space-y-1.5 font-[var(--font-mono)] text-[11px]">
                <div className="flex justify-between">
                  <span className="text-label-3">Engine</span>
                  <span>{snap?.stats.engineName || 'None'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-label-3">Format</span>
                  <span>{snap?.stats.formatLabel || 'Auto'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-label-3">Protection</span>
                  <span>{snap?.stats.drmSystem || 'None'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-label-3">Resolution</span>
                  <span className="tabular-nums">{snap?.stats.resolution || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-label-3">Bitrate</span>
                  <span className="tabular-nums">
                    {snap?.stats.bitrateKbps ? `${snap.stats.bitrateKbps} kbps` : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-label-3">Dropped Frames</span>
                  <span className="tabular-nums">{snap?.stats.droppedFrames ?? 0}</span>
                </div>
                <div className="pt-1 text-label-3 break-all">
                  {redactUrl(activePlayback.streamUrl)}
                </div>
              </div>
            </div>
          )}

          {activeDrawer === 'shortcuts' && (
            <div className="space-y-2 text-xs">
              <p className="font-semibold text-label-2">Keyboard Shortcuts</p>
              <div className="grid grid-cols-2 gap-y-1.5 text-[11px]">
                <span className="text-label-2">Play / Pause</span>
                <span className="text-right font-[var(--font-mono)]">Space / K</span>
                <span className="text-label-2">Seek -10s / +10s</span>
                <span className="text-right font-[var(--font-mono)]">← / →</span>
                <span className="text-label-2">Volume Up / Down</span>
                <span className="text-right font-[var(--font-mono)]">↑ / ↓</span>
                <span className="text-label-2">Mute</span>
                <span className="text-right font-[var(--font-mono)]">M</span>
                <span className="text-label-2">Fullscreen</span>
                <span className="text-right font-[var(--font-mono)]">F</span>
                <span className="text-label-2">Picture-in-Picture</span>
                <span className="text-right font-[var(--font-mono)]">P</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom VLC Control Bar */}
      <div
        className={`absolute bottom-0 left-0 right-0 z-30 bg-gradient-to-t from-black/95 via-black/80 to-transparent px-4 pb-4 pt-10 transition-opacity duration-200 lg:px-6 ${
          hudVisible || snap?.status === 'paused' ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        {/* Scrubber / Progress Bar */}
        <div className="mb-3 flex items-center gap-3">
          {snap?.seekable ? (
            <>
              <span className="w-12 text-right font-[var(--font-mono)] text-xs text-label tabular-nums">
                {formatTime(snap.currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={snap.duration || 100}
                step={0.5}
                value={Math.min(snap.currentTime, snap.duration || 100)}
                onChange={(e) => engineRef.current?.seekTo(Number(e.target.value))}
                aria-label="Seek timeline"
                className="h-1.5 flex-1 cursor-pointer accent-accent-text"
              />
              <span className="w-12 font-[var(--font-mono)] text-xs text-label-2 tabular-nums">
                {formatTime(snap.duration)}
              </span>
            </>
          ) : (
            <div className="flex w-full items-center justify-between text-xs text-label-2">
              <span className="inline-flex items-center gap-1.5">
                <Radio className="h-3.5 w-3.5 text-red-400" />
                Live
              </span>
              {snap?.currentTime ? (
                <span className="font-[var(--font-mono)] tabular-nums">
                  {formatTime(snap.currentTime)}
                </span>
              ) : null}
            </div>
          )}
        </div>

        {/* Action Buttons Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2">
            {adjacentTargets.prev && (
              <button
                type="button"
                onClick={() => playMedia(adjacentTargets.prev!)}
                aria-label="Previous"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-white hover:bg-white/10"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}

            {snap?.seekable && (
              <button
                type="button"
                onClick={() => engineRef.current?.seekRelative(-10)}
                aria-label="Rewind 10 seconds"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-white hover:bg-white/10"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => engineRef.current?.togglePlayPause()}
              aria-label={snap?.status === 'playing' ? 'Pause' : 'Play'}
              className="flex h-11 w-11 items-center justify-center rounded-lg bg-accent text-white hover:bg-accent-pressed"
            >
              {snap?.status === 'playing' ? (
                <Pause className="h-5 w-5 fill-current" />
              ) : (
                <Play className="h-5 w-5 fill-current ml-0.5" />
              )}
            </button>

            {snap?.seekable && (
              <button
                type="button"
                onClick={() => engineRef.current?.seekRelative(10)}
                aria-label="Forward 10 seconds"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-white hover:bg-white/10"
              >
                <RotateCw className="h-4 w-4" />
              </button>
            )}

            {adjacentTargets.next && (
              <button
                type="button"
                onClick={() => playMedia(adjacentTargets.next!)}
                aria-label="Next"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-white hover:bg-white/10"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            )}

            {/* Volume */}
            <div className="ml-1 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => engineRef.current?.toggleMute()}
                aria-label={snap?.muted ? 'Unmute' : 'Mute'}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-white hover:bg-white/10"
              >
                {snap?.muted || snap?.volume === 0 ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={snap?.muted ? 0 : snap?.volume ?? 1}
                onChange={(e) => engineRef.current?.setVolume(Number(e.target.value))}
                aria-label="Volume"
                className="hidden sm:block h-1 w-20 cursor-pointer accent-accent-text"
              />
            </div>
          </div>

          {/* Right VLC Menus */}
          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => setActiveDrawer(activeDrawer === 'tracks' ? null : 'tracks')}
              title="Audio & Subtitles"
              className={`flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ${
                activeDrawer === 'tracks' ? 'bg-accent text-white' : 'text-white hover:bg-white/10'
              }`}
            >
              <Captions className="h-4 w-4" />
              <span className="hidden md:inline">Audio / Sub</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveDrawer(activeDrawer === 'quality' ? null : 'quality')}
              title="Video Quality"
              className={`flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ${
                activeDrawer === 'quality' ? 'bg-accent text-white' : 'text-white hover:bg-white/10'
              }`}
            >
              <Settings2 className="h-4 w-4" />
              <span className="hidden md:inline">Quality</span>
            </button>

            {!activePlayback.isLive && (
              <button
                type="button"
                onClick={() => setActiveDrawer(activeDrawer === 'speed' ? null : 'speed')}
                title="Playback Speed"
                className={`flex h-10 items-center gap-1 rounded-lg px-2.5 font-[var(--font-mono)] text-xs tabular-nums ${
                  activeDrawer === 'speed' ? 'bg-accent text-white' : 'text-white hover:bg-white/10'
                }`}
              >
                <Gauge className="h-4 w-4" />
                <span>{snap?.playbackRate || 1}x</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveDrawer(activeDrawer === 'aspect' ? null : 'aspect')}
              title="Aspect Ratio"
              className={`flex h-10 w-10 items-center justify-center rounded-lg ${
                activeDrawer === 'aspect' ? 'bg-accent text-white' : 'text-white hover:bg-white/10'
              }`}
            >
              <Ratio className="h-4 w-4" />
            </button>

            {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
              <button
                type="button"
                onClick={() => void engineRef.current?.togglePictureInPicture()}
                aria-label="Picture-in-Picture"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-white hover:bg-white/10"
              >
                <PictureInPicture2 className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-white hover:bg-white/10"
            >
              {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
