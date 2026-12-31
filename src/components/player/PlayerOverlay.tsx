import {
  AlertTriangle,
  ArrowLeft,
  Captions,
  ChevronLeft,
  ChevronRight,
  Heart,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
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
import { isAndroidHost, nativeImmersive, nativePip, hasNativeHost } from '../../platform/host';
import { CaptureError, captureFromImage, captureFromVideo } from '../../recording/capture';
import { LiveImage, type LiveImageHandle } from '../media/LiveImage';
import { RecordButton } from '../recording/RecordButton';
import { redactUrl } from '../../security/cryptoVault';
import type { AspectRatioMode, Channel, PlaybackTarget } from '../../types/media';
import { channelTarget } from '../../media/channels';
import { failureReason, GENERIC_FAILURE, investigateFailure } from '../../player/failureReason';
import { zapKey } from '../../player/zap';
import { decodeSubtitle } from '../../player/subtitleParser';
import { canFindSubtitles, downloadSubtitle, findSubtitles, type OnlineSubtitle } from '../../media/onlineSubtitles';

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

const SUB_SIZES = { small: 'text-sm sm:text-base', normal: 'text-base sm:text-lg', large: 'text-xl sm:text-3xl' };
type SubSize = keyof typeof SUB_SIZES;
const readSubSize = (): SubSize => {
  try {
    const v = localStorage.getItem('tvmate.subtitleSize');
    if (v === 'small' || v === 'large') return v;
  } catch { /* storage is optional */ }
  return 'normal';
};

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
    updateSettings,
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
    null | 'menu' | 'tracks' | 'quality' | 'speed' | 'aspect' | 'stats' | 'sleep' | 'shortcuts'
  >(null);
  const [subLoadMsg, setSubLoadMsg] = useState('');
  const [subSize, setSubSize] = useState(readSubSize);
  const [sleepAt, setSleepAt] = useState(0);
  useEffect(() => {
    if (!sleepAt) return;
    const id = window.setTimeout(() => { setSleepAt(0); closePlayer(); }, Math.max(0, sleepAt - Date.now()));
    return () => window.clearTimeout(id);
  }, [sleepAt, closePlayer]);

  // When the engines give no cause, ask the server what it says about the address.
  const [found, setFound] = useState<{ url: string; reason: string } | null>(null);
  const failedUrl = snap?.status === 'failed' && !activePlayback?.preflightError &&
    failureReason(snap.errorMessage, navigator.onLine) === GENERIC_FAILURE ? activePlayback?.streamUrl : undefined;
  useEffect(() => {
    setFound(null);
    if (!failedUrl) return;
    let live = true;
    void investigateFailure(failedUrl).then((reason) => { if (live && reason) setFound({ url: failedUrl, reason }); });
    return () => { live = false; };
  }, [failedUrl]);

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

  const [online, setOnline] = useState<OnlineSubtitle[]>([]);
  // A search that finishes after the title changed belongs to nobody.
  const titleNow = useRef<string | undefined>(undefined);
  titleNow.current = activePlayback?.id;
  const searchOnline = async () => {
    const target = activePlayback;
    if (!target) return;
    setSubLoadMsg('Searching…');
    try {
      const found = await findSubtitles(target);
      if (titleNow.current !== target.id) return;
      setOnline(found);
      setSubLoadMsg(found.length ? '' : 'No subtitles found for this title.');
    } catch (err) {
      if (titleNow.current === target.id) setSubLoadMsg(err instanceof Error ? err.message : 'Subtitle search failed.');
    }
  };
  const useOnline = async (sub: OnlineSubtitle) => {
    const id = activePlayback?.id;
    setSubLoadMsg('Downloading…');
    try {
      const { text, remaining } = await downloadSubtitle(sub.id);
      if (titleNow.current !== id || !engineRef.current) return;
      engineRef.current.loadExternalSubtitle(sub.name, text);
      setOnline([]);
      setSubLoadMsg(remaining === undefined ? '' : `${remaining} downloads left today`);
    } catch (err) {
      if (titleNow.current === id) setSubLoadMsg(err instanceof Error ? err.message : 'Download failed.');
    }
  };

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
      onNativeZap: (zap) => nativeZap.current(zap),
      onNativeProgress: (target, position, duration) => void recordPlaybackProgress(target, position, duration),
      nativeHasNext: Boolean(adjacentTargets.next),
      aspectRatio: settings.defaultAspectRatio,
      playbackRate: settings.defaultPlaybackSpeed,
    });
    if (videoRef.current) engine.attachVideoElement(videoRef.current);
    void engine.load(activePlayback);
    setActiveDrawer(null);
    setSubLoadMsg('');
    setOnline([]);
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
        // On a TV, hidden controls must not keep the remote: Up/Down go back to changing channel.
        if (document.documentElement.dataset.tv === 'true') (document.activeElement as HTMLElement | null)?.blur();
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
    if (isAndroidHost()) {
      nativeImmersive(true);
      setIsFullscreen(true);
    }
    if (!hasNativeHost() && window.matchMedia?.('(pointer: coarse)').matches && !document.fullscreenElement) {
      void containerRef.current?.requestFullscreen?.().catch(() => {});
    }
    // Closing removes the full screen element, and that change never reaches the document listener.
    return () => {
      if (isAndroidHost()) nativeImmersive(false);
      setIsFullscreen(false);
      window.screen?.orientation?.unlock?.();
    };
  }, [open]);

  // Prev / Next navigation for Live channels & Series episodes
  const adjacentTargets = useMemo((): { prev: PlaybackTarget | null; next: PlaybackTarget | null; all?: Channel[] } => {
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
      if (idx === -1) return { prev: null, next: null, all: zappable };
      const prevCh = idx > 0 ? zappable[idx - 1] : null;
      const nextCh = idx < zappable.length - 1 ? zappable[idx + 1] : null;
      return {
        all: zappable,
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

  useEffect(() => {
    if (!activePlayback) { setSleepAt(0); setTyped(''); }
  }, [activePlayback]);

  // Channel numbers typed on a remote or keyboard, and the channel watched before this one.
  const [typed, setTyped] = useState('');
  const current = useRef<PlaybackTarget | null>(null);
  const previous = useRef<PlaybackTarget | null>(null);
  useEffect(() => {
    if (activePlayback?.kind !== 'channel') return;
    if (current.current && current.current.id !== activePlayback.id) previous.current = current.current;
    current.current = activePlayback;
  }, [activePlayback]);

  useEffect(() => {
    if (!typed) return;
    const id = window.setTimeout(() => {
      const hit = adjacentTargets.all?.find((c) => c.numberFromSource && c.number === Number(typed));
      if (hit) {
        setTyped('');
        playMedia(channelTarget(hit));
      } else if (!typed.endsWith('?')) setTyped(`${typed}?`);
      else setTyped('');
    }, 1500);
    return () => window.clearTimeout(id);
  }, [typed]);

  // Headset and keyboard "next / previous" keys.
  useEffect(() => {
    const session = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
    if (!session) return;
    const set = (action: MediaSessionAction, to: PlaybackTarget | null) => {
      try { session.setActionHandler(action, to ? () => playMedia(to) : null); } catch { /* not offered here */ }
    };
    set('nexttrack', adjacentTargets.next);
    set('previoustrack', adjacentTargets.prev);
    return () => { set('nexttrack', null); set('previoustrack', null); };
  }, [adjacentTargets, playMedia]);

  const last = () => (previous.current && adjacentTargets.all?.some((c) => c.id === previous.current!.id) ? previous.current : null);

  const toggleFullscreen = async () => {
    if (isAndroidHost()) {
      nativeImmersive(!isFullscreen);
      setIsFullscreen(!isFullscreen);
      return;
    }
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

  // Channel keys pressed inside the Android VLC player.
  // Presses can arrive faster than a portal answers, so each counts from the last channel asked for.
  const asked = useRef<string | null>(null);
  useEffect(() => { asked.current = null; }, [activePlayback]);
  const nativeZap = useRef<(zap: string) => void>(() => {});
  nativeZap.current = (zap) => {
    if (activePlayback?.kind === 'episode') {
      if (adjacentTargets.next) playMedia(adjacentTargets.next);
      else closePlayer();
      return;
    }
    const hit = /^\d+$/.test(zap) ? adjacentTargets.all?.find((c) => c.numberFromSource && c.number === Number(zap)) : undefined;
    const all = adjacentTargets.all ?? [];
    const at = all.findIndex((c) => c.id === (asked.current ?? activePlayback?.id));
    const near = at < 0 ? undefined : zap === 'next' ? all[at + 1] : zap === 'prev' ? all[at - 1] : undefined;
    const to = hit ? channelTarget(hit) : near ? channelTarget(near) : zap === 'last' ? last() : null;
    // At the end of the list or an unknown number the channel that is on keeps playing.
    if (!to) return;
    asked.current = to.id;
    playMedia(to);
  };

  // Keyboard shortcuts (VLC philosophy)
  useEffect(() => {
    if (!activePlayback) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      bumpHud();
      const engine = engineRef.current;
      if (!engine) return;

      if (activePlayback.kind === 'channel' && !e.ctrlKey && !e.metaKey && !e.altKey && !activeDrawer) {
        const focused = Boolean(document.activeElement && document.activeElement !== containerRef.current && containerRef.current?.contains(document.activeElement));
        const zap = zapKey(e, document.documentElement.dataset.tv === 'true', focused);
        if (zap) {
          e.preventDefault();
          if (zap.kind === 'digit') setTyped((t) => (t.replace(/.*\?$/, '') + zap.digit).slice(-5));
          else {
            const to = zap.kind === 'last' ? last() : zap.by === 1 ? adjacentTargets.next : adjacentTargets.prev;
            if (to) playMedia(to);
          }
          return;
        }
      }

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

  // Controls fade once the picture is moving, without waiting for a touch or mouse move.
  useEffect(() => {
    if (snap?.status === 'playing' && !activeDrawer) bumpHud();
  }, [snap?.status, activeDrawer]);

  // Pick the audio and subtitle choice made last time, when this video offers it.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !snap) return;
    try {
      const audio = snap.audioTracks.find((t) => t.label === localStorage.getItem('tvmate.audio'));
      if (audio && audio.id !== snap.currentAudioTrackId) engine.setAudioTrack(audio.id);
      const wanted = localStorage.getItem('tvmate.subtitle');
      const sub = snap.subtitleTracks.find((t) => t.label === wanted);
      if (sub && sub.id !== snap.currentSubtitleTrackId) engine.setSubtitleTrack(sub.id);
    } catch { /* storage is optional */ }
  }, [snap?.audioTracks, snap?.subtitleTracks]);

  if (!activePlayback) return null;

  const shown = hudVisible || snap?.status === 'paused' || Boolean(activeDrawer);
  const live = activePlayback.isLive;
  const played = snap?.duration ? (snap.currentTime / snap.duration) * 100 : 0;
  const busy = ['loading', 'buffering', 'reconnecting', 'failed', 'unsupported', 'gateway_required', 'ended'].includes(snap?.status ?? '');
  const icon = 'flex h-10 w-10 items-center justify-center text-white hover:text-white/70';
  const big = 'pointer-events-auto flex items-center justify-center text-white drop-shadow-lg hover:text-white/70';

  const favKind =
    activePlayback.kind === 'channel' || activePlayback.kind === 'vod' || activePlayback.kind === 'camera'
      ? activePlayback.kind
      : null;
  const favorited = favKind ? isFavorite(favKind, activePlayback.id) : false;

  // A TV is always full screen. "fit" becomes a cover there unless the person asked for bars back.
  const filling = (isFullscreen || document.documentElement.dataset.tv === 'true') &&
    settings.fillFullScreen !== false && (snap?.aspectRatio ?? 'fit') === 'fit';
  const aspectClass = (() => {
    // Fixed and behind the controls, so it reaches under notches and safe-area padding.
    if (filling) return 'fixed inset-0 -z-10 h-full w-full object-cover';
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
      const text = decodeSubtitle(new Uint8Array(await file.arrayBuffer()));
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
        swipeStart.current = (e.target as HTMLElement).matches('video, [data-surface]') ? { x: t.clientX, y: t.clientY } : null;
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
      data-live={activePlayback.kind === 'channel' ? '' : undefined}
      className="safe-overlay touch-none fixed inset-0 z-50 flex flex-col bg-black text-label select-none"
    >
      {/* Hidden external subtitle file picker */}
      <input
        ref={subFileInputRef}
        type="file"
        accept=".srt,.vtt,.ass,.ssa,text/vtt,application/x-subrip"
        onChange={handleSubtitleFile}
        className="hidden"
      />

      {typed && (
        <div role="status" className="absolute right-6 top-6 z-40 rounded-md bg-black/80 px-4 py-2 text-2xl font-semibold tabular-nums text-white">
          {typed.endsWith('?') ? `No channel ${typed.slice(0, -1)}` : typed}
        </div>
      )}

      {/* Video Surface */}
      <div
        data-surface
        className={`relative flex flex-1 items-center justify-center overflow-hidden ${filling ? '' : 'bg-black'}`}
        onClick={() => {
          bumpHud();
          if (activeDrawer) setActiveDrawer(null);
        }}
        onDoubleClick={(e) => {
          // Touch: double-tap a side to skip. Mouse and live TV: full screen.
          if (!activePlayback.isLive && window.matchMedia?.('(pointer: coarse)').matches) {
            engineRef.current?.seekRelative(e.clientX < window.innerWidth / 2 ? -10 : 10);
          } else void toggleFullscreen();
        }}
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
            data-sub-size={subSize}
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
            <span className={`inline-block whitespace-pre-line rounded bg-black/80 px-3 py-1.5 font-medium leading-snug text-white shadow-lg ${SUB_SIZES[subSize]}`}>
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
                ? `Trying again (${snap.reconnectAttempt} of 3)…`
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
            <h3 className="mt-4 text-lg font-semibold text-label">{activePlayback.isLive ? 'This channel isn’t responding' : 'This video couldn’t be played'}</h3>
            <p className="mt-2 max-w-md text-sm text-label-2">{activePlayback.preflightError && navigator.onLine ? snap.errorMessage : found && found.url === activePlayback.streamUrl ? found.reason : failureReason(snap.errorMessage, navigator.onLine)}</p>
            <div className="mt-5 flex items-center gap-3">
              {!(snap.status === 'unsupported' && activePlayback.drm?.length) && (
                <button
                  type="button"
                  // Portal links expire, so a failed one is asked for again rather than replayed.
                  onClick={() => activePlayback.preflightError || activePlayback.originalUrl
                    ? playMedia({ ...activePlayback, streamUrl: activePlayback.originalUrl ?? activePlayback.streamUrl, preflightError: undefined })
                    : void engineRef.current?.retry()}
                  className="inline-flex items-center gap-2 rounded-lg bg-label px-4 py-2 text-xs font-medium text-canvas hover:opacity-85"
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
                  className="inline-flex items-center gap-2 rounded-lg bg-label px-4 py-2 text-xs font-medium text-canvas hover:opacity-85"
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
            className="flex h-10 w-10 shrink-0 items-center justify-center text-white hover:text-white/70"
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
              className="flex h-10 w-10 items-center justify-center text-white hover:text-white/70"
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

        </div>
      </div>

      {/* Contextual VLC Control Drawers */}
      {activeDrawer && (
        <div
          className="absolute bottom-24 right-4 z-40 max-h-[calc(100dvh-7rem)] overflow-y-auto w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-white/15 bg-surface/95 p-4 shadow-2xl backdrop-blur-md lg:right-6"
          onClick={(e) => e.stopPropagation()}
        >
          {activeDrawer === 'menu' && (
            <div className="space-y-1">
              {activePlayback.kind === 'channel' && last() && last()!.id !== activePlayback.id && (
                <button type="button" onClick={() => playMedia(last()!)} className="flex w-full rounded-md px-3 py-2.5 text-left text-sm text-label hover:bg-white/5">
                  Back to {last()!.title}
                </button>
              )}
              {([
                ['quality', 'Quality'],
                ['tracks', 'Audio and subtitles'],
                ...(live ? [] : [['speed', 'Playback speed']]),
                ['aspect', 'Screen fit'],
                ['stats', 'Stream info'],
                ['sleep', sleepAt ? `Sleep timer (${Math.max(1, Math.ceil((sleepAt - Date.now()) / 60000))} min left)` : 'Sleep timer'],
                ...(window.matchMedia?.('(pointer: coarse)').matches ? [] : [['shortcuts', 'Keyboard shortcuts']]),
              ] as Array<['quality' | 'tracks' | 'speed' | 'aspect' | 'stats' | 'sleep' | 'shortcuts', string]>).map(([id, label]) => (
                <button key={id} type="button" onClick={() => setActiveDrawer(id)} className="flex w-full items-center justify-between rounded-md px-3 py-2.5 text-sm text-label hover:bg-white/5">
                  <span>{label}</span>
                  <ChevronRight className="h-4 w-4 text-label-3" />
                </button>
              ))}
            </div>
          )}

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
                          ? 'bg-label text-canvas'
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
                            ? 'bg-label text-canvas'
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
                    Load subtitle file
                  </button>
                </div>

                <div className="max-h-36 space-y-1 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.setSubtitleTrack('off')}
                    className={`flex w-full rounded-md px-3 py-1.5 text-xs ${
                      snap?.currentSubtitleTrackId === 'off'
                        ? 'bg-label text-canvas'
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
                          ? 'bg-label text-canvas'
                          : 'text-label hover:bg-white/5'
                      }`}
                    >
                      <span className="truncate">{sub.label}</span>
                      {sub.isExternal && <span className="text-[11px] opacity-75">External</span>}
                    </button>
                  ))}
                </div>

                {canFindSubtitles(activePlayback) && (
                  <button type="button" onClick={() => void searchOnline()} className="mt-1 w-full rounded-md bg-elevated px-3 py-1.5 text-xs text-label hover:bg-hover">
                    Find subtitles online
                  </button>
                )}
                {online.length > 0 && (
                  <div className="mt-1 max-h-36 space-y-1 overflow-y-auto">
                    {online.map((sub) => (
                      <button key={sub.id} type="button" onClick={() => void useOnline(sub)} className="block w-full truncate rounded-md px-3 py-1.5 text-left text-xs text-label hover:bg-white/5">
                        {sub.label}
                      </button>
                    ))}
                  </div>
                )}

                {subLoadMsg && <p className="mt-1.5 text-[11px] text-label-2">{subLoadMsg}</p>}

                <div className="flex items-center gap-1.5 pt-1">
                  <span className="mr-auto text-xs text-label-2">Subtitle size</span>
                  {(Object.keys(SUB_SIZES) as SubSize[]).map((size) => (
                    <button
                      key={size}
                      type="button"
                      aria-pressed={subSize === size}
                      onClick={() => {
                        setSubSize(size);
                        try { localStorage.setItem('tvmate.subtitleSize', size); } catch { /* storage is optional */ }
                      }}
                      className={`rounded-md px-2 py-1 text-xs capitalize ${subSize === size ? 'bg-label text-canvas' : 'bg-elevated text-label'}`}
                    >
                      {size}
                    </button>
                  ))}
                </div>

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
                          ? 'bg-label text-canvas'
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
                        // Choosing Fit while full screen means the whole picture, bars included.
                        if (isFullscreen || document.documentElement.dataset.tv === 'true') void updateSettings({ fillFullScreen: mode !== 'fit' });
                        setActiveDrawer(null);
                      }}
                      className={`rounded-md py-2 text-xs uppercase ${
                        (filling ? 'cover' : snap?.aspectRatio) === mode
                          ? 'bg-label text-canvas'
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

          {activeDrawer === 'sleep' && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-label-2">Stop playing after</p>
              <div className="grid grid-cols-3 gap-1.5">
                {[0, 15, 30, 45, 60, 90].map((min) => (
                  <button
                    key={min}
                    type="button"
                    onClick={() => { setSleepAt(min ? Date.now() + min * 60000 : 0); setActiveDrawer(null); }}
                    className="rounded-md bg-elevated py-2 text-xs text-label hover:bg-hover"
                  >
                    {min ? `${min} min` : 'Off'}
                  </button>
                ))}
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
                {activePlayback.kind === 'channel' && (
                  <>
                    <span className="text-label-2">Next / previous channel</span>
                    <span className="text-right font-[var(--font-mono)]">PgUp / PgDn</span>
                    <span className="text-label-2">Go to channel number</span>
                    <span className="text-right font-[var(--font-mono)]">0–9</span>
                    <span className="text-label-2">Last channel</span>
                    <span className="text-right font-[var(--font-mono)]">L</span>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Centre transport */}
      {shown && !busy && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-12 bg-black/40">
          {!live && snap?.seekable && (
            <button type="button" onClick={() => engineRef.current?.seekRelative(-10)} aria-label="Rewind 10 seconds" className={`${big} h-12 w-12`}>
              <RotateCcw className="h-8 w-8" />
            </button>
          )}
          <button type="button" onClick={() => engineRef.current?.togglePlayPause()} aria-label={snap?.status === 'playing' ? 'Pause' : 'Play'} className={`${big} h-16 w-16`}>
            {snap?.status === 'playing' ? <Pause className="h-10 w-10 fill-current" /> : <Play className="ml-1 h-10 w-10 fill-current" />}
          </button>
          {!live && snap?.seekable && (
            <button type="button" onClick={() => engineRef.current?.seekRelative(10)} aria-label="Forward 10 seconds" className={`${big} h-12 w-12`}>
              <RotateCw className="h-8 w-8" />
            </button>
          )}
        </div>
      )}

      {/* Bottom bar: timeline, then time on the left and options on the right */}
      <div className={`absolute bottom-0 left-0 right-0 z-30 bg-gradient-to-t from-black/90 to-transparent px-3 pb-3 pt-10 transition-opacity duration-200 lg:px-6 ${shown ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        {live ? (
          // A live stream has no end to scrub to: the marker stays pinned at the right.
          <div aria-hidden="true" className="relative mx-1 my-2 h-1 rounded-full bg-red-600">
            <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-red-600" />
          </div>
        ) : snap?.seekable ? (
          <input
            type="range"
            min={0}
            max={snap.duration || 100}
            step={0.5}
            value={Math.min(snap.currentTime, snap.duration || 100)}
            onChange={(e) => engineRef.current?.seekTo(Number(e.target.value))}
            aria-label="Seek timeline"
            className="scrub"
            style={{ '--played': `${played}%` } as React.CSSProperties}
          />
        ) : null}

        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            {adjacentTargets.prev && (
              <button type="button" onClick={() => playMedia(adjacentTargets.prev!)} aria-label="Previous" className={icon}>
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            {adjacentTargets.next && (
              <button type="button" onClick={() => playMedia(adjacentTargets.next!)} aria-label="Next" className={icon}>
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
            <button type="button" onClick={() => engineRef.current?.toggleMute()} aria-label={snap?.muted ? 'Unmute' : 'Mute'} className={icon}>
              {snap?.muted || snap?.volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <input type="range" min={0} max={1} step={0.05} value={snap?.muted ? 0 : snap?.volume ?? 1} onChange={(e) => engineRef.current?.setVolume(Number(e.target.value))} aria-label="Volume" className="hidden h-1 w-20 cursor-pointer accent-white sm:block" />
            {live ? (
              // Pausing falls behind; pressing LIVE reloads at the newest picture.
              <button type="button" onClick={() => void engineRef.current?.retry()} aria-label="Go to live" className="ml-2 inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                <span className={`h-2 w-2 rounded-full ${snap?.status === 'paused' ? 'bg-white/40' : 'bg-red-600'}`} />
                LIVE
              </button>
            ) : (
              snap?.seekable && (
                <span className="ml-2 whitespace-nowrap font-[var(--font-mono)] text-xs tabular-nums text-white">
                  {formatTime(snap.currentTime)} / {formatTime(snap.duration)}
                </span>
              )
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => setActiveDrawer(activeDrawer === 'tracks' ? null : 'tracks')} aria-label="Audio and subtitles" className={icon}>
              <Captions className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => setActiveDrawer(activeDrawer ? null : 'menu')} aria-label="Settings" className={icon}>
              <Settings2 className="h-5 w-5" />
            </button>
            {(isAndroidHost() || document.pictureInPictureEnabled) && (
              <button type="button" onClick={() => { if (isAndroidHost()) nativePip(); else void engineRef.current?.togglePictureInPicture(); }} aria-label="Picture-in-Picture" className={icon}>
                <PictureInPicture2 className="h-4 w-4" />
              </button>
            )}
            <button type="button" onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'} className={icon}>
              {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
