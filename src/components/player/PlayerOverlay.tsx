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
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PlaybackEngine, type PlaybackSnapshot } from '../../player/PlaybackEngine';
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
  } = useApp();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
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

  // Create PlaybackEngine lifecycle
  useEffect(() => {
    const engine = new PlaybackEngine();
    engine.configure({
      autoReconnect: settings.autoReconnect,
      preferLowLatency: settings.preferLowLatencyHls,
      aspectRatio: settings.defaultAspectRatio,
      playbackRate: settings.defaultPlaybackSpeed,
    });
    engineRef.current = engine;
    const unsub = engine.subscribe(setSnap);
    return () => {
      unsub();
      engine.destroy();
      engineRef.current = null;
    };
  }, [
    settings.autoReconnect,
    settings.preferLowLatencyHls,
    settings.defaultAspectRatio,
    settings.defaultPlaybackSpeed,
  ]);

  // Attach video element & load target
  useEffect(() => {
    if (!activePlayback || !engineRef.current) return;
    if (videoRef.current) {
      engineRef.current.attachVideoElement(videoRef.current);
    }
    void engineRef.current.load(activePlayback);
    setActiveDrawer(null);
    setSubLoadMsg('');
  }, [activePlayback]);

  // Persist watch progress periodically for non-live items
  useEffect(() => {
    if (!activePlayback || activePlayback.isLive || !snap) return;
    if (snap.status !== 'playing') return;
    const id = window.setInterval(() => {
      if (snap.currentTime > 3) {
        void recordPlaybackProgress(activePlayback, snap.currentTime, snap.duration);
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [activePlayback, snap, recordPlaybackProgress]);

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
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Prev / Next navigation for Live channels & Series episodes
  const adjacentTargets = useMemo(() => {
    if (!activePlayback) return { prev: null, next: null };
    if (activePlayback.kind === 'channel') {
      const idx = channels.findIndex((c) => c.id === activePlayback.id);
      if (idx === -1) return { prev: null, next: null };
      const prevCh = idx > 0 ? channels[idx - 1] : null;
      const nextCh = idx < channels.length - 1 ? channels[idx + 1] : null;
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
  }, [activePlayback, channels, series]);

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
            if (snap && !activePlayback.isLive && snap.currentTime > 3) {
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
      onTouchStart={bumpHud}
      className="fixed inset-0 z-50 flex flex-col bg-black text-[#f3f5f8] select-none"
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
        {snap?.stats.engineName === 'MJPEG' ? (
          <img
            src={activePlayback.streamUrl}
            alt={activePlayback.title}
            referrerPolicy="no-referrer"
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
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0b0d10] p-6 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-white/10 bg-[#12151b]">
              <Volume2 className="h-9 w-9 text-[#3b82f6]" />
            </div>
            <p className="mt-4 text-lg font-semibold text-[#f3f5f8]">{activePlayback.title}</p>
            <p className="mt-1 text-xs text-[#9aa3b2]">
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
            <Loader2 className="h-9 w-9 animate-spin text-[#3b82f6]" />
            <p className="mt-3 text-sm font-medium text-[#f3f5f8]">
              {snap.status === 'reconnecting'
                ? snap.errorMessage || 'Reconnecting to stream...'
                : snap.status === 'buffering'
                ? 'Buffering media...'
                : `Connecting to ${activePlayback.title}...`}
            </p>
          </div>
        )}

        {(snap?.status === 'failed' ||
          snap?.status === 'unsupported' ||
          snap?.status === 'gateway_required') && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0b0d10]/95 p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10">
              <AlertTriangle className="h-6 w-6 text-amber-400" />
            </div>
            <h3 className="mt-4 text-lg font-semibold text-[#f3f5f8]">
              {snap.status === 'gateway_required'
                ? 'Playback Gateway Required'
                : snap.status === 'unsupported'
                ? 'Unsupported Media Format'
                : 'Stream Playback Failed'}
            </h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-[#9aa3b2]">
              {snap.errorMessage}
            </p>
            <p className="mt-2 font-[var(--font-mono)] text-xs text-[#657083]">
              {redactUrl(activePlayback.streamUrl)}
            </p>
            <div className="mt-5 flex items-center gap-3">
              <button
                type="button"
                onClick={() => void engineRef.current?.retry()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#3b82f6] px-4 py-2 text-xs font-medium text-white hover:bg-[#2563eb]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry Connection</span>
              </button>
              <button
                type="button"
                onClick={closePlayer}
                className="rounded-lg border border-white/15 bg-[#12151b] px-4 py-2 text-xs font-medium text-[#f3f5f8] hover:bg-[#181c24]"
              >
                Exit Player
              </button>
            </div>
          </div>
        )}

        {snap?.status === 'ended' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 p-6 text-center">
            <p className="text-lg font-semibold text-[#f3f5f8]">Playback Ended</p>
            <div className="mt-4 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.seekTo(0);
                  engineRef.current?.togglePlayPause();
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#181c24] px-4 py-2 text-xs font-medium text-white hover:bg-[#1f242f]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Replay</span>
              </button>
              {adjacentTargets.next && (
                <button
                  type="button"
                  onClick={() => playMedia(adjacentTargets.next!)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#3b82f6] px-4 py-2 text-xs font-medium text-white hover:bg-[#2563eb]"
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
              if (snap && !activePlayback.isLive && snap.currentTime > 3) {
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
                <span className="font-[var(--font-mono)] text-xs text-[#9aa3b2] tabular-nums">
                  CH {activePlayback.channelNumber}
                </span>
              )}
              <h2 className="truncate text-sm font-semibold text-white sm:text-base">
                {activePlayback.title}
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#9aa3b2]">
              {activePlayback.isLive && (
                <span className="inline-flex items-center gap-1 font-medium text-red-400">
                  <Radio className="h-3 w-3" />
                  LIVE
                </span>
              )}
              {activePlayback.subtitle && (
                <span className="truncate">{activePlayback.subtitle}</span>
              )}
              {snap?.stats.resolution && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-[var(--font-mono)] tabular-nums">{snap.stats.resolution}</span>
                </>
              )}
              {snap?.stats.engineName && snap.stats.engineName !== 'None' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{snap.stats.engineName}</span>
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
          className="absolute bottom-24 right-4 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-white/15 bg-[#12151b]/95 p-4 shadow-2xl backdrop-blur-md lg:right-6"
          onClick={(e) => e.stopPropagation()}
        >
          {activeDrawer === 'quality' && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#9aa3b2]">Video Quality</p>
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
                          ? 'bg-[#3b82f6] text-white'
                          : 'text-[#f3f5f8] hover:bg-white/5'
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
                <p className="text-xs text-[#657083]">
                  Single-rendition stream (no alternate ABR levels exposed by source).
                </p>
              )}
            </div>
          )}

          {activeDrawer === 'tracks' && (
            <div className="space-y-4">
              <div>
                <p className="mb-1.5 text-xs font-semibold text-[#9aa3b2]">Audio Tracks</p>
                {snap && snap.audioTracks.length > 0 ? (
                  <div className="space-y-1">
                    {snap.audioTracks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => engineRef.current?.setAudioTrack(t.id)}
                        className={`flex w-full items-center justify-between rounded-md px-3 py-1.5 text-xs ${
                          snap.currentAudioTrackId === t.id
                            ? 'bg-[#3b82f6] text-white'
                            : 'text-[#f3f5f8] hover:bg-white/5'
                        }`}
                      >
                        <span>{t.label}</span>
                        {t.language && <span className="opacity-75">{t.language}</span>}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#657083]">Default audio track active.</p>
                )}
              </div>

              <div className="border-t border-white/[0.08] pt-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#9aa3b2]">Subtitles</p>
                  <button
                    type="button"
                    onClick={() => subFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#3b82f6] hover:underline"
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
                        ? 'bg-[#3b82f6] text-white'
                        : 'text-[#f3f5f8] hover:bg-white/5'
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
                          ? 'bg-[#3b82f6] text-white'
                          : 'text-[#f3f5f8] hover:bg-white/5'
                      }`}
                    >
                      <span className="truncate">{sub.label}</span>
                      {sub.isExternal && <span className="text-[10px] opacity-75">External</span>}
                    </button>
                  ))}
                </div>

                {subLoadMsg && <p className="mt-1.5 text-[11px] text-[#9aa3b2]">{subLoadMsg}</p>}

                {/* Subtitle Sync Controls */}
                {snap && snap.currentSubtitleTrackId !== 'off' && (
                  <div className="mt-3 flex items-center justify-between rounded-md border border-white/10 bg-[#0b0d10] px-2.5 py-1.5 text-xs">
                    <span className="text-[#9aa3b2]">Sync Offset</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => engineRef.current?.adjustSubtitleSync(-0.5)}
                        className="rounded bg-[#181c24] px-2 py-0.5 text-white hover:bg-[#1f242f]"
                      >
                        -0.5s
                      </button>
                      <span className="w-12 text-center font-[var(--font-mono)] tabular-nums">
                        {snap.subtitleOffsetSeconds > 0 ? `+${snap.subtitleOffsetSeconds}` : snap.subtitleOffsetSeconds}s
                      </span>
                      <button
                        type="button"
                        onClick={() => engineRef.current?.adjustSubtitleSync(0.5)}
                        className="rounded bg-[#181c24] px-2 py-0.5 text-white hover:bg-[#1f242f]"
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
              <p className="text-xs font-semibold text-[#9aa3b2]">Playback Speed</p>
              {activePlayback.isLive ? (
                <p className="text-xs text-[#657083]">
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
                          ? 'bg-[#3b82f6] text-white'
                          : 'bg-[#181c24] text-[#f3f5f8] hover:bg-[#1f242f]'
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
              <p className="text-xs font-semibold text-[#9aa3b2]">Aspect Ratio & Crop</p>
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
                          ? 'bg-[#3b82f6] text-white'
                          : 'bg-[#181c24] text-[#f3f5f8] hover:bg-[#1f242f]'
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
              <p className="font-semibold text-[#9aa3b2]">Playback Diagnostics</p>
              <div className="space-y-1.5 font-[var(--font-mono)] text-[11px]">
                <div className="flex justify-between">
                  <span className="text-[#657083]">Engine</span>
                  <span>{snap?.stats.engineName || 'None'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#657083]">Format</span>
                  <span>{snap?.stats.formatLabel || 'Auto'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#657083]">Resolution</span>
                  <span className="tabular-nums">{snap?.stats.resolution || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#657083]">Bitrate</span>
                  <span className="tabular-nums">
                    {snap?.stats.bitrateKbps ? `${snap.stats.bitrateKbps} kbps` : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#657083]">Dropped Frames</span>
                  <span className="tabular-nums">{snap?.stats.droppedFrames ?? 0}</span>
                </div>
                <div className="pt-1 text-[#657083] break-all">
                  {redactUrl(activePlayback.streamUrl)}
                </div>
              </div>
            </div>
          )}

          {activeDrawer === 'shortcuts' && (
            <div className="space-y-2 text-xs">
              <p className="font-semibold text-[#9aa3b2]">Keyboard Shortcuts</p>
              <div className="grid grid-cols-2 gap-y-1.5 text-[11px]">
                <span className="text-[#9aa3b2]">Play / Pause</span>
                <span className="text-right font-[var(--font-mono)]">Space / K</span>
                <span className="text-[#9aa3b2]">Seek -10s / +10s</span>
                <span className="text-right font-[var(--font-mono)]">← / →</span>
                <span className="text-[#9aa3b2]">Volume Up / Down</span>
                <span className="text-right font-[var(--font-mono)]">↑ / ↓</span>
                <span className="text-[#9aa3b2]">Mute</span>
                <span className="text-right font-[var(--font-mono)]">M</span>
                <span className="text-[#9aa3b2]">Fullscreen</span>
                <span className="text-right font-[var(--font-mono)]">F</span>
                <span className="text-[#9aa3b2]">Picture-in-Picture</span>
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
              <span className="w-12 text-right font-[var(--font-mono)] text-xs text-[#f3f5f8] tabular-nums">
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
                className="h-1.5 flex-1 cursor-pointer accent-[#3b82f6]"
              />
              <span className="w-12 font-[var(--font-mono)] text-xs text-[#9aa3b2] tabular-nums">
                {formatTime(snap.duration)}
              </span>
            </>
          ) : (
            <div className="flex w-full items-center justify-between text-xs text-[#9aa3b2]">
              <span className="inline-flex items-center gap-1.5">
                <Radio className="h-3.5 w-3.5 text-red-400" />
                Live stream — live edge active (no provider timeshift)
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
                className="hidden sm:flex h-10 w-10 items-center justify-center rounded-lg text-white hover:bg-white/10"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => engineRef.current?.togglePlayPause()}
              aria-label={snap?.status === 'playing' ? 'Pause' : 'Play'}
              className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#3b82f6] text-white hover:bg-[#2563eb]"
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
                className="hidden sm:flex h-10 w-10 items-center justify-center rounded-lg text-white hover:bg-white/10"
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
                className="hidden sm:block h-1 w-20 cursor-pointer accent-[#3b82f6]"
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
                activeDrawer === 'tracks' ? 'bg-[#3b82f6] text-white' : 'text-white hover:bg-white/10'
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
                activeDrawer === 'quality' ? 'bg-[#3b82f6] text-white' : 'text-white hover:bg-white/10'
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
                  activeDrawer === 'speed' ? 'bg-[#3b82f6] text-white' : 'text-white hover:bg-white/10'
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
                activeDrawer === 'aspect' ? 'bg-[#3b82f6] text-white' : 'text-white hover:bg-white/10'
              }`}
            >
              <Ratio className="h-4 w-4" />
            </button>

            {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
              <button
                type="button"
                onClick={() => void engineRef.current?.togglePictureInPicture()}
                aria-label="Picture-in-Picture"
                className="hidden sm:flex h-10 w-10 items-center justify-center rounded-lg text-white hover:bg-white/10"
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
