import {
  CalendarClock,
  Eye,
  EyeOff,
  Heart,
  History,
  Lock,
  Maximize2,
  Play,
  Radio,
  Search,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PlaybackEngine, type PlaybackSnapshot } from '../../player/PlaybackEngine';
import type { Channel, EpgProgram } from '../../types/media';
import { MediaArtwork } from '../ui/MediaArtwork';

function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const LiveTvView: React.FC = () => {
  const {
    channels,
    epg,
    history,
    favorites,
    settings,
    updateSettings,
    playMedia,
    toggleFavorite,
    isFavorite,
    parentalUnlocked,
    verifyParentalPin,
    lockParental,
  } = useApp();

  const [selectedGroup, setSelectedGroup] = useState<string>('__ALL__');
  const [searchQuery, setSearchQuery] = useState('');
  const [showHiddenGroups, setShowHiddenGroups] = useState(false);
  const [previewChannel, setPreviewChannel] = useState<Channel | null>(null);
  const [previewMuted, setPreviewMuted] = useState(true);
  const [pinPromptOpen, setPinPromptOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [pendingLockedAction, setPendingLockedAction] = useState<(() => void) | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(120);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewEngineRef = useRef<PlaybackEngine | null>(null);
  const [previewSnap, setPreviewSnap] = useState<PlaybackSnapshot | null>(null);

  // Initialize compact preview playback engine
  useEffect(() => {
    const engine = new PlaybackEngine();
    engine.configure({ autoReconnect: settings.autoReconnect, preferLowLatency: settings.preferLowLatencyHls });
    previewEngineRef.current = engine;
    const unsub = engine.subscribe(setPreviewSnap);
    return () => {
      unsub();
      engine.destroy();
      previewEngineRef.current = null;
    };
  }, [settings.autoReconnect, settings.preferLowLatencyHls]);

  useEffect(() => {
    if (previewEngineRef.current && previewVideoRef.current) {
      previewEngineRef.current.attachVideoElement(previewVideoRef.current);
    }
  }, [previewChannel]);

  useEffect(() => {
    if (!previewChannel || !previewEngineRef.current) return;
    if (previewMuted !== previewSnap?.muted) {
      previewEngineRef.current.toggleMute();
    }
  }, [previewMuted, previewChannel, previewSnap?.muted]);

  const startPreview = (ch: Channel) => {
    setPreviewChannel(ch);
    if (previewEngineRef.current) {
      previewEngineRef.current.setVolume(previewMuted ? 0 : 0.8);
      if (previewMuted && !previewSnap?.muted) {
        previewEngineRef.current.toggleMute();
      }
      void previewEngineRef.current.load({
        id: ch.id,
        kind: 'channel',
        sourceId: ch.sourceId,
        title: ch.name,
        subtitle: ch.group,
        streamUrl: ch.streamUrl,
        formatHint: ch.formatHint,
        poster: ch.logo,
        isLive: true,
        supportsTimeshift: ch.supportsCatchup,
        epgId: ch.epgId,
        channelNumber: ch.number,
      });
    }
  };

  const groups = useMemo(() => {
    const set = new Set<string>();
    for (const ch of channels) set.add(ch.group);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [channels]);

  const hiddenSet = useMemo(() => new Set(settings.hiddenGroups), [settings.hiddenGroups]);
  const lockedGroupSet = useMemo(() => new Set(settings.lockedGroups), [settings.lockedGroups]);
  const lockedChannelSet = useMemo(() => new Set(settings.lockedChannelIds), [settings.lockedChannelIds]);

  const recentChannelIds = useMemo(
    () => new Set(history.filter((h) => h.kind === 'channel').map((h) => h.itemId)),
    [history]
  );

  const favoriteChannelIds = useMemo(
    () => new Set(favorites.filter((f) => f.kind === 'channel').map((f) => f.itemId)),
    [favorites]
  );

  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return channels.filter((ch) => {
      if (!showHiddenGroups && hiddenSet.has(ch.group) && selectedGroup !== ch.group) {
        return false;
      }
      if (selectedGroup === '__FAV__' && !favoriteChannelIds.has(ch.id)) return false;
      if (selectedGroup === '__RECENT__' && !recentChannelIds.has(ch.id)) return false;
      if (
        selectedGroup !== '__ALL__' &&
        selectedGroup !== '__FAV__' &&
        selectedGroup !== '__RECENT__' &&
        ch.group !== selectedGroup
      ) {
        return false;
      }
      if (q) {
        return (
          ch.name.toLowerCase().includes(q) ||
          String(ch.number).includes(q) ||
          ch.group.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [channels, selectedGroup, searchQuery, showHiddenGroups, hiddenSet, favoriteChannelIds, recentChannelIds]);

  const activeChannel = previewChannel || filteredChannels[0] || null;

  const now = Date.now();
  const epgByChannel = useMemo(() => {
    const map = new Map<string, EpgProgram[]>();
    for (const p of epg) {
      const arr = map.get(p.channelEpgId) || [];
      arr.push(p);
      map.set(p.channelEpgId, arr);
    }
    return map;
  }, [epg]);

  const getCurrentAndNext = (epgId?: string) => {
    if (!epgId) return { current: undefined, next: undefined, upcoming: [] as EpgProgram[] };
    const list = epgByChannel.get(epgId) || [];
    const current = list.find((p) => p.start <= now && p.end >= now);
    const upcoming = list.filter((p) => p.start > now);
    return { current, next: upcoming[0], upcoming };
  };

  const requirePinIfLocked = (ch: Channel, action: () => void) => {
    const isLocked = lockedGroupSet.has(ch.group) || lockedChannelSet.has(ch.id);
    if (isLocked && settings.parentalPinHash && !parentalUnlocked) {
      setPendingLockedAction(() => action);
      setPinInput('');
      setPinError('');
      setPinPromptOpen(true);
      return;
    }
    action();
  };

  const handleOpenFullscreen = (ch: Channel) => {
    requirePinIfLocked(ch, () => {
      previewEngineRef.current?.stop();
      const { current } = getCurrentAndNext(ch.epgId);
      playMedia({
        id: ch.id,
        kind: 'channel',
        sourceId: ch.sourceId,
        title: ch.name,
        subtitle: current?.title || ch.group,
        streamUrl: ch.streamUrl,
        formatHint: ch.formatHint,
        poster: ch.logo,
        isLive: true,
        supportsTimeshift: ch.supportsCatchup,
        epgId: ch.epgId,
        channelNumber: ch.number,
        isSample: ch.isSample,
      });
    });
  };

  const toggleGroupHidden = (group: string) => {
    const next = hiddenSet.has(group)
      ? settings.hiddenGroups.filter((g) => g !== group)
      : [...settings.hiddenGroups, group];
    void updateSettings({ hiddenGroups: next });
  };

  const toggleChannelLock = (chId: string) => {
    const next = lockedChannelSet.has(chId)
      ? settings.lockedChannelIds.filter((id) => id !== chId)
      : [...settings.lockedChannelIds, chId];
    void updateSettings({ lockedChannelIds: next });
  };

  const activeEpg = getCurrentAndNext(activeChannel?.epgId);

  return (
    <div className="flex h-[calc(100vh-3.5rem-4rem)] flex-col lg:h-[calc(100vh-3.5rem)] lg:flex-row overflow-hidden">
      {/* Column 1: Channel Groups (MYTVOnline+ left pane) */}
      <div className="flex shrink-0 flex-col border-b border-white/[0.07] bg-[#0e1015] lg:w-60 lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-3 py-2.5">
          <span className="text-xs font-semibold tracking-wide text-[#9aa3b2]">
            Channel Groups
          </span>
          <button
            type="button"
            onClick={() => setShowHiddenGroups((v) => !v)}
            className="text-[11px] font-medium text-[#657083] hover:text-[#f3f5f8]"
            title="Show or hide hidden categories"
          >
            {showHiddenGroups ? 'Hide Hidden' : `Hidden (${hiddenSet.size})`}
          </button>
        </div>

        <div className="no-scrollbar flex gap-1 overflow-x-auto p-2 lg:flex-col lg:overflow-y-auto">
          <button
            type="button"
            onClick={() => setSelectedGroup('__ALL__')}
            className={`flex items-center justify-between rounded-md px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              selectedGroup === '__ALL__'
                ? 'bg-[#1a202c] text-[#f3f5f8]'
                : 'text-[#9aa3b2] hover:bg-white/[0.04]'
            }`}
          >
            <span>All Channels</span>
            <span className="ml-2 text-[#657083] tabular-nums">{channels.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedGroup('__FAV__')}
            className={`flex items-center justify-between rounded-md px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              selectedGroup === '__FAV__'
                ? 'bg-[#1a202c] text-[#f3f5f8]'
                : 'text-[#9aa3b2] hover:bg-white/[0.04]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Heart className="h-3.5 w-3.5 text-amber-400" />
              Favorites
            </span>
            <span className="ml-2 text-[#657083] tabular-nums">{favoriteChannelIds.size}</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedGroup('__RECENT__')}
            className={`flex items-center justify-between rounded-md px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              selectedGroup === '__RECENT__'
                ? 'bg-[#1a202c] text-[#f3f5f8]'
                : 'text-[#9aa3b2] hover:bg-white/[0.04]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-[#3b82f6]" />
              Recent
            </span>
            <span className="ml-2 text-[#657083] tabular-nums">{recentChannelIds.size}</span>
          </button>

          <div className="my-1 hidden border-t border-white/[0.06] lg:block" />

          {groups.map((grp) => {
            const isHidden = hiddenSet.has(grp);
            if (isHidden && !showHiddenGroups) return null;
            const active = selectedGroup === grp;
            return (
              <div key={grp} className="group flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedGroup(grp)}
                  className={`flex flex-1 items-center justify-between rounded-md px-3 py-2 text-left text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#1a202c] text-[#f3f5f8]'
                      : 'text-[#9aa3b2] hover:bg-white/[0.04]'
                  } ${isHidden ? 'opacity-50' : ''}`}
                >
                  <span className="truncate max-w-[140px]">{grp}</span>
                  {lockedGroupSet.has(grp) && <Lock className="h-3 w-3 shrink-0 text-[#657083]" />}
                </button>
                <button
                  type="button"
                  onClick={() => toggleGroupHidden(grp)}
                  aria-label={isHidden ? `Unhide ${grp}` : `Hide ${grp}`}
                  className="hidden h-7 w-7 items-center justify-center rounded text-[#657083] hover:bg-white/5 hover:text-[#f3f5f8] lg:group-hover:flex"
                >
                  {isHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Column 2: Virtualized Channel List */}
      <div className="flex flex-1 flex-col min-w-0 border-b border-white/[0.07] bg-[#0b0d10] md:border-b-0 md:border-r lg:max-w-md">
        <div className="flex items-center gap-2 border-b border-white/[0.07] px-3 py-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#657083]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleLimit(120);
              }}
              placeholder="Filter channels by name or number..."
              className="h-8 w-full rounded-md border border-white/10 bg-[#12151b] pl-8 pr-3 text-xs text-[#f3f5f8] placeholder-[#657083] focus:border-[#3b82f6] focus:outline-none"
            />
          </div>
          {settings.parentalPinHash && (
            <button
              type="button"
              onClick={() => {
                if (parentalUnlocked) lockParental();
                else {
                  setPinInput('');
                  setPinError('');
                  setPinPromptOpen(true);
                }
              }}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-white/10 bg-[#12151b] px-2.5 text-xs text-[#9aa3b2] hover:text-white"
              title="Parental lock status"
            >
              {parentalUnlocked ? <Unlock className="h-3.5 w-3.5 text-[#3b82f6]" /> : <Lock className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>

        <div
          className="flex-1 overflow-y-auto divide-y divide-white/[0.05]"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.scrollTop + el.clientHeight >= el.scrollHeight - 240 && visibleLimit < filteredChannels.length) {
              setVisibleLimit((prev) => prev + 100);
            }
          }}
        >
          {filteredChannels.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#9aa3b2]">
              No channels match this group or filter.
            </div>
          ) : (
            filteredChannels.slice(0, visibleLimit).map((ch) => {
              const selected = activeChannel?.id === ch.id;
              const fav = isFavorite('channel', ch.id);
              const { current } = getCurrentAndNext(ch.epgId);
              const progressPct = current
                ? Math.min(100, Math.max(0, ((now - current.start) / (current.end - current.start)) * 100))
                : 0;
              const isLocked = lockedGroupSet.has(ch.group) || lockedChannelSet.has(ch.id);

              return (
                <div
                  key={ch.id}
                  className={`flex items-center gap-3 px-3 py-2.5 transition-colors ${
                    selected ? 'bg-[#171c26]' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <button
                    type="button"
                    data-nav-focusable="true"
                    onClick={() => requirePinIfLocked(ch, () => startPreview(ch))}
                    onDoubleClick={() => handleOpenFullscreen(ch)}
                    className="flex flex-1 items-center gap-3 min-w-0 text-left"
                  >
                    <span className="w-8 shrink-0 text-right font-[var(--font-mono)] text-xs text-[#657083] tabular-nums">
                      {ch.number}
                    </span>
                    <MediaArtwork
                      src={ch.logo}
                      alt={ch.name}
                      kind="logo"
                      className="h-9 w-9 shrink-0 rounded border border-white/[0.07] object-contain bg-[#12151b]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-[#f3f5f8]">
                          {ch.name}
                        </span>
                        {ch.supportsCatchup && (
                          <CalendarClock
                            className="h-3.5 w-3.5 shrink-0 text-[#3b82f6]"
                            aria-label="Catch-up supported"
                          />
                        )}
                        {isLocked && <Lock className="h-3 w-3 shrink-0 text-amber-400" />}
                      </div>
                      <p className="truncate text-xs text-[#9aa3b2]">
                        {current ? current.title : ch.group}
                      </p>
                      {current && (
                        <div className="mt-1 h-0.5 w-full overflow-hidden rounded-full bg-white/10">
                          <div className="h-full bg-[#3b82f6]" style={{ width: `${progressPct}%` }} />
                        </div>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void toggleFavorite({
                          itemId: ch.id,
                          kind: 'channel',
                          sourceId: ch.sourceId,
                          title: ch.name,
                          subtitle: ch.group,
                          image: ch.logo,
                        })
                      }
                      aria-label={fav ? `Remove ${ch.name} from favorites` : `Favorite ${ch.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded text-[#657083] hover:bg-white/5 hover:text-amber-400"
                    >
                      <Heart className={`h-3.5 w-3.5 ${fav ? 'fill-amber-400 text-amber-400' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleChannelLock(ch.id)}
                      aria-label={isLocked ? `Unlock ${ch.name}` : `Lock ${ch.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded text-[#657083] hover:bg-white/5 hover:text-[#f3f5f8]"
                    >
                      <Lock className={`h-3.5 w-3.5 ${isLocked ? 'text-amber-400' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenFullscreen(ch)}
                      aria-label={`Play ${ch.name} fullscreen`}
                      className="flex h-8 w-8 items-center justify-center rounded bg-[#181c24] text-[#f3f5f8] hover:bg-[#3b82f6]"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Column 3: Compact Preview + EPG Schedule */}
      <div className="hidden md:flex flex-1 flex-col bg-[#0e1015] overflow-y-auto">
        {activeChannel ? (
          <div className="p-4 lg:p-5 space-y-5">
            {/* Compact Live Preview */}
            <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-white/10 bg-black">
              {previewChannel ? (
                <>
                  <video
                    ref={previewVideoRef}
                    playsInline
                    className="h-full w-full object-contain"
                  />
                  {previewSnap?.status === 'failed' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-4 text-center">
                      <p className="text-xs font-medium text-red-400">
                        {previewSnap.errorMessage || 'Preview unavailable'}
                      </p>
                      <button
                        type="button"
                        onClick={() => void previewEngineRef.current?.retry()}
                        className="mt-2 rounded bg-[#181c24] px-3 py-1.5 text-xs text-white hover:bg-[#1f242f]"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#12151b] p-4 text-center">
                  <MediaArtwork
                    src={activeChannel.logo}
                    alt={activeChannel.name}
                    kind="logo"
                    className="h-14 w-14 rounded-lg object-contain"
                  />
                  <div>
                    <p className="text-sm font-semibold text-[#f3f5f8]">{activeChannel.name}</p>
                    <p className="mt-0.5 text-xs text-[#9aa3b2]">
                      Select a channel to start live preview or press Play for fullscreen
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => startPreview(activeChannel)}
                      className="rounded-md border border-white/15 bg-[#181c24] px-3.5 py-1.5 text-xs font-medium text-[#f3f5f8] hover:bg-[#1f242f]"
                    >
                      Start Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenFullscreen(activeChannel)}
                      className="rounded-md bg-[#3b82f6] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#2563eb]"
                    >
                      Play Fullscreen
                    </button>
                  </div>
                </div>
              )}

              {previewChannel && (
                <div className="absolute bottom-2.5 right-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewMuted((m) => !m)}
                    className="flex h-8 w-8 items-center justify-center rounded-md bg-black/75 text-white hover:bg-black"
                    aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'}
                  >
                    {previewMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenFullscreen(activeChannel)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#3b82f6] px-3 text-xs font-medium text-white hover:bg-[#2563eb]"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span>Fullscreen</span>
                  </button>
                </div>
              )}
            </div>

            {/* Channel Header & Now/Next */}
            <div className="space-y-2 border-b border-white/[0.07] pb-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-[#f3f5f8]">
                  <span className="mr-2 font-[var(--font-mono)] text-sm text-[#657083] tabular-nums">
                    #{activeChannel.number}
                  </span>
                  {activeChannel.name}
                </h2>
                <span className="text-xs text-[#9aa3b2]">{activeChannel.group}</span>
              </div>

              {activeEpg.current ? (
                <div className="rounded-lg border border-white/[0.07] bg-[#12151b] p-3.5">
                  <div className="flex items-center justify-between text-xs text-[#9aa3b2]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-red-400">
                      <Radio className="h-3.5 w-3.5" />
                      On Now
                    </span>
                    <span className="font-[var(--font-mono)] tabular-nums">
                      {formatClock(activeEpg.current.start)} – {formatClock(activeEpg.current.end)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[#f3f5f8]">
                    {activeEpg.current.title}
                  </p>
                  {activeEpg.current.description && (
                    <p className="mt-1 text-xs leading-relaxed text-[#9aa3b2]">
                      {activeEpg.current.description}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#657083]">
                  No EPG program guide mapped for this channel. Attach an XMLTV source in Source Manager to view live schedules.
                </p>
              )}
            </div>

            {/* Upcoming Program Schedule */}
            {activeEpg.upcoming.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold tracking-wide text-[#9aa3b2]">
                  Upcoming Schedule
                </h3>
                <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.07] bg-[#12151b]">
                  {activeEpg.upcoming.slice(0, 8).map((prog) => (
                    <div key={prog.id} className="p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#f3f5f8]">{prog.title}</span>
                        <span className="shrink-0 font-[var(--font-mono)] text-[11px] text-[#657083] tabular-nums">
                          {formatClock(prog.start)} – {formatClock(prog.end)}
                        </span>
                      </div>
                      {prog.description && (
                        <p className="mt-1 line-clamp-2 text-xs text-[#9aa3b2]">{prog.description}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center p-8 text-xs text-[#657083]">
            Select a channel from the list to inspect EPG and start playback.
          </div>
        )}
      </div>

      {/* Parental PIN Prompt Modal */}
      {pinPromptOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xs rounded-xl border border-white/10 bg-[#12151b] p-5">
            <h3 className="text-base font-semibold text-[#f3f5f8]">Parental Control PIN</h3>
            <p className="mt-1 text-xs text-[#9aa3b2]">
              Enter your PIN to unlock protected channels.
            </p>
            <input
              type="password"
              inputMode="numeric"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="Enter PIN"
              autoFocus
              className="mt-3 h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-white focus:border-[#3b82f6] focus:outline-none"
            />
            {pinError && <p className="mt-2 text-xs text-red-400">{pinError}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPinPromptOpen(false)}
                className="rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-[#9aa3b2] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await verifyParentalPin(pinInput);
                  if (!ok) {
                    setPinError('Incorrect PIN.');
                    return;
                  }
                  setPinPromptOpen(false);
                  if (pendingLockedAction) {
                    pendingLockedAction();
                    setPendingLockedAction(null);
                  }
                }}
                className="rounded-lg bg-[#3b82f6] px-4 py-2 text-xs font-medium text-white hover:bg-[#2563eb]"
              >
                Unlock
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
