import { Maximize, Tv } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { canCatchUp, catchupUrlFor, pastPrograms } from '../../catchup/catchup';
import { useApp } from '../../context/AppContext';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { resolveStreamUrl, streamNeedsResolution } from '../../adapters/sourceRegistry';
import { looksLikeTv } from '../../platform/tv';
import { channelTarget, summariseGroups } from '../../media/channels';
import { PlaybackEngine, type PlaybackSnapshot } from '../../player/PlaybackEngine';
import type { Channel, EpgProgram } from '../../types/media';
import { ChannelActions } from './ChannelActions';
import { ChannelDetail } from './ChannelDetail';
import { computeWindow } from '../ui/virtual';
import { ChannelRow } from './ChannelRow';
import { GroupBar, ManageGroups, type Chip } from './GroupBar';
import { PinPrompt } from './PinPrompt';

const ALL = '__all__';
const FAVORITES = '__fav__';
const RECENT = '__recent__';
/** One row: 52px of content and a 1px hairline. The list is windowed, so this must be exact. */
const ROW_HEIGHT = 53;
const COLUMN_MIN = 320;
const COLUMN_GAP = 24;

const LAST_KEY = 'tvmate.lastChannel';
const readLast = () => { try { return localStorage.getItem(LAST_KEY); } catch { return null; } };

type PinRequest = { title: string; hint: string; run: () => void } | null;

export const LiveTvView: React.FC = () => {
  const {
    channels,
    epg,
    history,
    favorites,
    settings,
    capabilities,
    updateSettings,
    playMedia,
    activePlayback,
    sources,
    toggleFavorite,
    isFavorite,
    parentalUnlocked,
    verifyParentalPin,
  } = useApp();

  const isWide = useMediaQuery('(min-width: 1024px)');

  // Phones and upright tablets keep the picture on screen while browsing. TVs keep the remote layout.
  const docked = !isWide && !looksLikeTv(navigator.userAgent, window.location.search);

  const [active, setActive] = useState(ALL);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionsFor, setActionsFor] = useState<Channel | null>(null);
  const [managing, setManaging] = useState(false);
  const [pin, setPin] = useState<PinRequest>(null);
  const [muted, setMuted] = useState(!docked);
  const [snapshot, setSnapshot] = useState<PlaybackSnapshot | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const engineRef = useRef<PlaybackEngine | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState({ scrollTop: 0, viewport: 800, width: 360 });

  const hasPin = Boolean(settings.parentalPinHash);
  const hiddenGroups = useMemo(() => new Set(settings.hiddenGroups), [settings.hiddenGroups]);
  const lockedGroups = useMemo(() => new Set(settings.lockedGroups), [settings.lockedGroups]);
  const lockedChannels = useMemo(() => new Set(settings.lockedChannelIds), [settings.lockedChannelIds]);
  const isLocked = useCallback(
    (ch: Channel) => Boolean(ch.locked) || lockedChannels.has(ch.id) || lockedGroups.has(ch.group),
    [lockedChannels, lockedGroups]
  );

  // ---- what exists -------------------------------------------------------------------------------
  const groups = useMemo(() => summariseGroups(channels), [channels]);

  const recent = useMemo(() => {
    const byId = new Map(channels.map((c) => [c.id, c]));
    return history
      .filter((h) => h.kind === 'channel')
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((h) => byId.get(h.itemId))
      .filter((c): c is Channel => Boolean(c))
      .slice(0, 30);
  }, [history, channels]);

  const favoriteIds = useMemo(() => new Set(favorites.filter((f) => f.kind === 'channel').map((f) => f.itemId)), [favorites]);

  // A group that no longer exists (hidden, or its source was removed) must not leave the list empty.
  const visibleGroups = groups.filter((g) => !hiddenGroups.has(g.name));
  useEffect(() => {
    if (active === ALL) return;
    const stillThere =
      (active === FAVORITES && favoriteIds.size > 0) ||
      (active === RECENT && recent.length > 0) ||
      visibleGroups.some((g) => g.name === active);
    if (!stillThere) setActive(ALL);
  }, [active, favoriteIds.size, recent.length, visibleGroups]);

  const chips: Chip[] = useMemo(() => {
    const list: Chip[] = [{ key: ALL, label: 'All' }];
    if (favoriteIds.size > 0) list.push({ key: FAVORITES, label: 'Favorites' });
    if (recent.length > 0) list.push({ key: RECENT, label: 'Recent' });
    if (visibleGroups.length > 1) for (const g of visibleGroups) list.push({ key: g.name, label: g.name });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [favoriteIds.size, recent.length, groups, hiddenGroups]);

  // ---- the list ----------------------------------------------------------------------------------
  const list = useMemo(() => {
    let base: Channel[];
    if (active === FAVORITES) base = channels.filter((c) => favoriteIds.has(c.id));
    else if (active === RECENT) base = recent;
    else if (active === ALL) base = channels.filter((c) => !hiddenGroups.has(c.group));
    else base = channels.filter((c) => c.group === active);
    return base;
  }, [channels, active, favoriteIds, recent, hiddenGroups]);

  const showLogo = capabilities.hasLogos;

  // Programme on now, only for the rows on screen, and only if the source has a guide at all.
  const now = Date.now();
  const epgByChannel = useMemo(() => {
    const map = new Map<string, EpgProgram[]>();
    for (const p of epg) {
      const arr = map.get(p.channelEpgId);
      if (arr) arr.push(p);
      else map.set(p.channelEpgId, [p]);
    }
    return map;
  }, [epg]);

  const guideFor = useCallback(
    (ch: Channel) => {
      const programmes = ch.epgId ? epgByChannel.get(ch.epgId) : undefined;
      if (!programmes) return { current: undefined, upcoming: [] as EpgProgram[] };
      const current = programmes.find((p) => p.start <= now && p.end >= now);
      const upcoming = programmes.filter((p) => p.start > now).sort((a, b) => a.start - b.start).slice(0, 4);
      return { current, upcoming };
    },
    [epgByChannel, now]
  );

  // ---- parental PIN ------------------------------------------------------------------------------
  const requirePin = useCallback(
    (needed: boolean, title: string, hint: string, run: () => void) => {
      if (needed && hasPin && !parentalUnlocked) setPin({ title, hint, run });
      else run();
    },
    [hasPin, parentalUnlocked]
  );

  const submitPin = async (value: string) => {
    if (!(await verifyParentalPin(value))) return false;
    const run = pin?.run;
    setPin(null);
    run?.();
    return true;
  };

  // ---- actions -----------------------------------------------------------------------------------
  const playFullscreen = useCallback(
    (ch: Channel) =>
      requirePin(isLocked(ch), 'Locked channel', 'Enter your parental PIN to watch this channel.', () => {
        setActionsFor(null);
        playMedia(channelTarget(ch));
      }),
    [isLocked, playMedia, requirePin]
  );

  const toggleFav = (ch: Channel) =>
    void toggleFavorite({ itemId: ch.id, kind: 'channel', sourceId: ch.sourceId, title: ch.name, subtitle: ch.group, image: ch.logo });

  const toggleLock = (ch: Channel) => {
    const locking = !lockedChannels.has(ch.id);
    const apply = () => {
      const next = new Set(settings.lockedChannelIds);
      if (locking) next.add(ch.id);
      else next.delete(ch.id);
      void updateSettings({ lockedChannelIds: Array.from(next) });
    };
    // Locking is always allowed; removing a lock needs the PIN.
    requirePin(!locking, 'Unlock channel', 'Enter your parental PIN to remove this lock.', apply);
  };

  const toggleHiddenGroup = (name: string) => {
    const next = new Set(settings.hiddenGroups);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    void updateSettings({ hiddenGroups: Array.from(next) });
  };

  const toggleLockedGroup = (name: string) => {
    const locking = !lockedGroups.has(name);
    const apply = () => {
      const next = new Set(settings.lockedGroups);
      if (locking) next.add(name);
      else next.delete(name);
      void updateSettings({ lockedGroups: Array.from(next) });
    };
    requirePin(!locking, 'Unlock group', 'Enter your parental PIN to remove this lock.', apply);
  };

  // First tap plays in the preview; on phones a second tap on the same channel goes full screen.
  const activate = (ch: Channel) => {
    if (!isWide && (!docked || ch.id === selectedId)) return playFullscreen(ch);
    requirePin(isLocked(ch), 'Locked channel', 'Enter your parental PIN to preview this channel.', () => setSelectedId(ch.id));
  };

  const selected = (isWide || docked) && selectedId ? channels.find((c) => c.id === selectedId) ?? null : null;

  // ---- windowing: only the rows near the viewport exist in the page -------------------------------
  // Wide screens scroll the channel column; phones scroll the page, which lets the header tuck away.
  const columns = isWide && !selected ? Math.max(1, Math.min(4, Math.floor((view.width + COLUMN_GAP) / (COLUMN_MIN + COLUMN_GAP)))) : 1;
  const rows = useMemo(() => {
    const out: Channel[][] = [];
    for (let i = 0; i < list.length; i += columns) out.push(list.slice(i, i + columns));
    return out;
  }, [list, columns]);
  const win = computeWindow({ scrollTop: view.scrollTop, viewport: view.viewport, rowHeight: ROW_HEIGHT, count: rows.length, overscan: 8 });

  useEffect(() => {
    const scroller = isWide || docked ? sectionRef.current : null;
    const target: HTMLElement | Window = scroller ?? window;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const el = listRef.current;
      if (!el) return;
      const lr = el.getBoundingClientRect();
      const sr = scroller ? scroller.getBoundingClientRect() : { top: 0, height: window.innerHeight };
      setView({ scrollTop: Math.max(0, sr.top - lr.top), viewport: sr.height, width: lr.width });
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    target.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      target.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [isWide, docked, rows.length, selected?.id]);

  // A different group starts from the top.
  useEffect(() => {
    sectionRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [active]);

  // ---- catch-up (earlier programmes the provider has kept) -------------------------------------
  const watchCatchup = (ch: Channel, prog: EpgProgram) => {
    const url = catchupUrlFor(ch, prog, Date.now());
    if (!url) return;
    requirePin(isLocked(ch), 'Locked channel', 'Enter your parental PIN to watch this channel.', () => {
      engineRef.current?.stop();
      playMedia({ ...channelTarget(ch), title: `${ch.name}: ${prog.title}`, subtitle: 'Catch-up', streamUrl: url, isLive: false });
    });
  };

  // ---- preview (wide screens only, created on first use) -----------------------------------------
  useEffect(() => {
    if (!selected || activePlayback) {
      engineRef.current?.stop();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (!engineRef.current) {
      const engine = new PlaybackEngine();
      engine.subscribe(setSnapshot);
      engineRef.current = engine;
    }
    const engine = engineRef.current;
    engine.configure({ autoReconnect: settings.autoReconnect, preferLowLatency: settings.preferLowLatencyHls });
    engine.attachVideoElement(video);
    // Provider logins are filled in only now, in memory, the same way full screen does it.
    let stale = false;
    const target = { ...channelTarget(selected), resumePositionSeconds: undefined };
    void (async () => {
      try {
        const streamUrl = streamNeedsResolution(target.streamUrl)
          ? await resolveStreamUrl(target.streamUrl, target.sourceId, sources)
          : target.streamUrl;
        if (!stale) await engine.load({ ...target, streamUrl });
      } catch (err) {
        if (!stale) await engine.load({ ...target, preflightError: err instanceof Error ? err.message : 'Could not prepare this stream.' });
      }
    })();
    return () => {
      stale = true;
    };
    // The preview restarts only when the selected channel changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, Boolean(activePlayback)]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !selected) return;
    if (snapshot && snapshot.muted !== muted) engine.toggleMute();
  }, [muted, snapshot, selected]);

  useEffect(
    () => () => {
      engineRef.current?.destroy();
      engineRef.current = null;
    },
    []
  );

  useEffect(() => {
    if (!isWide && !docked) setSelectedId(null);
  }, [isWide, docked]);

  // Come back from full screen on whichever channel was being watched.
  useEffect(() => {
    if (!docked || activePlayback?.kind !== 'channel') return;
    const ch = channels.find((c) => c.id === activePlayback.id);
    if (ch && (!isLocked(ch) || parentalUnlocked)) setSelectedId(ch.id);
  }, [docked, activePlayback, channels, isLocked, parentalUnlocked]);

  // Open on the last channel. A locked channel never starts by itself.
  useEffect(() => {
    if (!docked || selectedId || channels.length === 0) return;
    const open = channels.filter((c) => !isLocked(c) && !hiddenGroups.has(c.group));
    const start = open.find((c) => c.id === readLast()) ?? open[0];
    if (start) setSelectedId(start.id);
  }, [docked, selectedId, channels, isLocked, hiddenGroups]);

  useEffect(() => {
    if (!docked || !selectedId) return;
    try { localStorage.setItem(LAST_KEY, selectedId); } catch { /* private mode */ }
  }, [docked, selectedId]);

  // ---- render ------------------------------------------------------------------------------------
  const showBar = chips.length > 1;
  const detail = selected ? guideFor(selected) : null;

  return (
    <div
      className={
        docked
          ? 'flex h-[var(--dock-height)] flex-col overflow-hidden short-landscape:flex-row'
          : 'lg:flex lg:h-[calc(100dvh-3.5rem-env(safe-area-inset-top))]'
      }
    >
      {docked && selected && (
        <div data-dock className="shrink-0 short-landscape:flex short-landscape:w-[55%] short-landscape:flex-col">
          <div data-force-dark="true" className="relative aspect-video max-h-[40dvh] w-full bg-black short-landscape:max-h-none short-landscape:min-h-0 short-landscape:flex-1">
            <video ref={videoRef} playsInline className="absolute inset-0 h-full w-full object-contain" onClick={() => playFullscreen(selected)} />
            {['failed', 'unsupported', 'gateway_required'].includes(snapshot?.status ?? '') ? (
              <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black p-3 text-center">
                <p className="text-sm font-semibold text-label">This channel isn’t responding</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={() => void engineRef.current?.retry()} className="h-11 rounded-lg bg-elevated px-4 text-sm font-medium text-label">Try again</button>
                  <button type="button" onClick={() => setSelectedId(list[(list.findIndex((c) => c.id === selected.id) + 1) % list.length]?.id ?? selected.id)} className="h-11 rounded-lg bg-label px-4 text-sm font-medium text-canvas">Next channel</button>
                  <button type="button" onClick={() => playFullscreen(selected)} className="h-11 rounded-lg px-3 text-sm text-label-2">Full screen</button>
                </div>
              </div>
            ) : (
              <>
                {['loading', 'buffering', 'reconnecting'].includes(snapshot?.status ?? '') && (
                  <p role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-label-2">
                    {snapshot?.status === 'reconnecting' ? `Trying again (${snapshot.reconnectAttempt} of 3)…` : 'Connecting…'}
                  </p>
                )}
                <button type="button" aria-label="Full screen" onClick={() => playFullscreen(selected)} className="absolute bottom-1 right-1 flex h-11 w-11 items-center justify-center text-white drop-shadow">
                  <Maximize className="h-5 w-5" />
                </button>
              </>
            )}
          </div>
          <div className="min-w-0 px-3 py-2">
            <p className="truncate text-base font-semibold text-label">{selected.number ? `${selected.number} · ` : ''}{selected.name}</p>
            {detail?.current && <p className="truncate text-xs text-label-2">{detail.current.title}</p>}
          </div>
        </div>
      )}
      <section
        ref={sectionRef}
        // The list scrolls by itself here, so its group bar sticks to its own top, not below the header.
        style={docked ? ({ '--chrome-top': '0px' } as React.CSSProperties) : undefined}
        aria-label="Channels"
        className={`min-w-0 lg:overflow-y-auto ${docked ? 'min-h-0 flex-1 overflow-y-auto' : ''} ${selected && !docked ? 'lg:w-[26rem] lg:flex-none lg:border-r lg:border-white/[0.07]' : 'lg:flex-1'}`}
      >
        {showBar && (
          <GroupBar
            chips={chips}
            active={active}
            onChange={setActive}
            onManage={groups.length > 1 ? () => setManaging(true) : undefined}
          />
        )}

        {list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <Tv className="h-8 w-8 text-label-3" aria-hidden="true" />
            <p className="text-sm text-label-2">No channels here.</p>
          </div>
        ) : (
          <div key={active} className="page-in">
          <div ref={listRef} style={{ paddingTop: win.padTop, paddingBottom: win.padBottom }}>
            {rows.slice(win.start, win.end).map((row) => (
              <div
                key={row[0].id}
                className={columns > 1 ? 'grid gap-x-6 px-4' : ''}
                style={columns > 1 ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
              >
                {row.map((ch) => {
                  const g = capabilities.hasEpg ? guideFor(ch) : undefined;
                  const progress = g?.current
                    ? Math.min(100, Math.max(0, ((now - g.current.start) / (g.current.end - g.current.start)) * 100))
                    : undefined;
                  return (
                    <ChannelRow
                      key={ch.id}
                      channel={ch}
                      showLogo={showLogo}
                      now={g?.current}
                      progress={progress}
                      showGroup={active === FAVORITES || active === RECENT}
                      favorite={favoriteIds.has(ch.id)}
                      locked={isLocked(ch)}
                      catchup={canCatchUp(ch)}
                      selected={selected?.id === ch.id}
                      onActivate={activate}
                      onOpen={playFullscreen}
                      onMore={setActionsFor}
                    />
                  );
                })}
              </div>
            ))}
          </div>
          </div>
        )}
      </section>

      {!docked && selected && detail && (
        <div className="hidden min-w-0 flex-1 lg:block lg:overflow-y-auto">
          <ChannelDetail
            channel={selected}
            videoRef={videoRef}
            snapshot={snapshot}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
            now={detail.current}
            upcoming={detail.upcoming}
            catchup={
              canCatchUp(selected)
                ? {
                    programs: pastPrograms(epgByChannel.get(selected.epgId ?? '') ?? [], selected, now),
                    days: selected.catchupDays,
                    onWatch: (p) => watchCatchup(selected, p),
                  }
                : undefined
            }
            favorite={favoriteIds.has(selected.id)}
            locked={isLocked(selected)}
            canLock={hasPin}
            onPlay={() => playFullscreen(selected)}
            onFavorite={() => toggleFav(selected)}
            onLock={() => toggleLock(selected)}
            onClose={() => setSelectedId(null)}
          />
        </div>
      )}

      {actionsFor && (
        <ChannelActions
          channel={actionsFor}
          favorite={isFavorite('channel', actionsFor.id)}
          locked={isLocked(actionsFor)}
          canLock={hasPin}
          onPlay={() => playFullscreen(actionsFor)}
          onFavorite={() => {
            toggleFav(actionsFor);
            setActionsFor(null);
          }}
          onLock={() => {
            toggleLock(actionsFor);
            setActionsFor(null);
          }}
          onClose={() => setActionsFor(null)}
        />
      )}

      {managing && (
        <ManageGroups
          groups={groups}
          hidden={hiddenGroups}
          locked={lockedGroups}
          canLock={hasPin}
          onToggleHidden={toggleHiddenGroup}
          onToggleLocked={toggleLockedGroup}
          onClose={() => setManaging(false)}
        />
      )}

      {pin && <PinPrompt title={pin.title} hint={pin.hint} onSubmit={submitPin} onClose={() => setPin(null)} />}
    </div>
  );
};
