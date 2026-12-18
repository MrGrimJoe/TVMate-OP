import { Camera, ChevronRight, FolderPlus, Info, Play, Radio, Tv } from 'lucide-react';
import React, { useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { MediaArtwork } from '../ui/MediaArtwork';

interface RailProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}

const ContentRail: React.FC<RailProps> = ({ title, actionLabel, onAction, children }) => (
  <section className="space-y-3">
    <div className="flex items-center justify-between px-4 lg:px-6">
      <h2 className="text-base font-semibold tracking-tight text-[#f3f5f8] lg:text-lg">
        {title}
      </h2>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex items-center gap-1 text-xs font-medium text-[#9aa3b2] transition-colors hover:text-[#f3f5f8] whitespace-nowrap"
        >
          <span>{actionLabel}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
    <div className="no-scrollbar flex gap-3.5 overflow-x-auto px-4 pb-1 lg:px-6">
      {children}
    </div>
  </section>
);

export const HomeView: React.FC = () => {
  const {
    sources,
    channels,
    vod,
    series,
    epg,
    cameras,
    favorites,
    history,
    playMedia,
    setSection,
    setSelectedVod,
    setSelectedSeries,
    setUniversalLinkOpen,
  } = useApp();

  const featuredVod = vod[0] || null;
  const featuredChannel = !featuredVod ? channels[0] || null : null;

  const continueWatching = useMemo(
    () =>
      history.filter(
        (h) =>
          (h.kind === 'vod' || h.kind === 'episode') &&
          h.positionSeconds > 5 &&
          (!h.durationSeconds || h.positionSeconds < h.durationSeconds * 0.95)
      ),
    [history]
  );

  const recentLiveChannels = useMemo(() => {
    const recentIds = history
      .filter((h) => h.kind === 'channel')
      .map((h) => h.itemId);
    const byId = new Map(channels.map((c) => [c.id, c]));
    const matched = recentIds
      .map((id) => byId.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
    return matched.length > 0 ? matched : channels.slice(0, 12);
  }, [history, channels]);

  const recentMovies = useMemo(
    () => [...vod].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).slice(0, 14),
    [vod]
  );

  const now = Date.now();
  const currentProgramByEpg = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of epg) {
      if (p.start <= now && p.end >= now) {
        map.set(p.channelEpgId, p.title);
      }
    }
    return map;
  }, [epg, now]);

  const hasAnyContent =
    channels.length > 0 || vod.length > 0 || series.length > 0 || cameras.length > 0;

  if (!hasAnyContent) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-20 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl border border-white/10 bg-[#12151b]">
          <Tv className="h-7 w-7 text-[#3b82f6]" />
        </div>
        <h1 className="mt-5 text-2xl font-bold tracking-tight text-[#f3f5f8]">
          No active media sources configured
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#9aa3b2]">
          TVmate OP does not supply proprietary streams. Add an Xtream Codes portal, M3U
          playlist, Stalker portal, camera feed, or direct media URL to populate your library.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setSection('sources')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#3b82f6] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#2563eb]"
          >
            <FolderPlus className="h-4 w-4" />
            Add Content Source
          </button>
          <button
            type="button"
            onClick={() => setUniversalLinkOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#12151b] px-4 py-2.5 text-sm font-medium text-[#f3f5f8] hover:bg-[#181c24]"
          >
            Open Direct Link
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-8">
      {/* Featured Content Banner — MYTVOnline+ Cinema Anchor */}
      {(featuredVod || featuredChannel) && (
        <section className="relative overflow-hidden border-b border-white/[0.07] bg-[#0e1116]">
          <div className="relative h-[280px] sm:h-[340px] lg:h-[390px] w-full">
            <MediaArtwork
              src={featuredVod?.backdrop || featuredVod?.poster || featuredChannel?.logo}
              alt={featuredVod?.title || featuredChannel?.name || 'Featured Media'}
              kind="backdrop"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0b0d10] via-[#0b0d10]/65 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0b0d10]/95 via-[#0b0d10]/55 to-transparent" />

            <div className="absolute inset-0 flex items-end p-5 lg:p-8">
              <div className="max-w-2xl space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#9aa3b2]">
                  {featuredVod?.isSample && (
                    <>
                      <span className="font-medium text-[#3b82f6]">Sample Open Media</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>{featuredVod ? featuredVod.category : featuredChannel?.group}</span>
                  {featuredVod?.year && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{featuredVod.year}</span>
                    </>
                  )}
                  {featuredVod?.runtimeMinutes && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{featuredVod.runtimeMinutes} min</span>
                    </>
                  )}
                </div>

                <h1 className="text-2xl font-bold tracking-tight text-[#f3f5f8] sm:text-3xl lg:text-4xl">
                  {featuredVod ? featuredVod.title : featuredChannel?.name}
                </h1>

                {featuredVod?.description && (
                  <p className="line-clamp-2 max-w-xl text-sm leading-relaxed text-[#9aa3b2]">
                    {featuredVod.description}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1.5">
                  <button
                    type="button"
                    data-nav-focusable="true"
                    onClick={() => {
                      if (featuredVod) {
                        playMedia({
                          id: featuredVod.id,
                          kind: 'vod',
                          sourceId: featuredVod.sourceId,
                          title: featuredVod.title,
                          subtitle: featuredVod.category,
                          streamUrl: featuredVod.streamUrl,
                          formatHint: featuredVod.formatHint,
                          poster: featuredVod.poster,
                          isLive: false,
                          isSample: featuredVod.isSample,
                        });
                      } else if (featuredChannel) {
                        playMedia({
                          id: featuredChannel.id,
                          kind: 'channel',
                          sourceId: featuredChannel.sourceId,
                          title: featuredChannel.name,
                          subtitle: featuredChannel.group,
                          streamUrl: featuredChannel.streamUrl,
                          formatHint: featuredChannel.formatHint,
                          poster: featuredChannel.logo,
                          isLive: true,
                          supportsTimeshift: featuredChannel.supportsCatchup,
                          epgId: featuredChannel.epgId,
                          channelNumber: featuredChannel.number,
                          isSample: featuredChannel.isSample,
                        });
                      }
                    }}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#3b82f6] px-5 text-sm font-medium text-white transition-colors hover:bg-[#2563eb]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>Play Now</span>
                  </button>

                  {featuredVod && (
                    <button
                      type="button"
                      data-nav-focusable="true"
                      onClick={() => setSelectedVod(featuredVod)}
                      className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/15 bg-[#12151b]/90 px-4 text-sm font-medium text-[#f3f5f8] transition-colors hover:bg-[#181c24]"
                    >
                      <Info className="h-4 w-4" />
                      <span>Details</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Continue Watching Rail (Real viewing history only) */}
      {continueWatching.length > 0 && (
        <ContentRail title="Continue Watching">
          {continueWatching.map((entry) => {
            const pct =
              entry.durationSeconds > 0
                ? Math.min(100, Math.round((entry.positionSeconds / entry.durationSeconds) * 100))
                : 0;
            return (
              <button
                key={entry.id}
                type="button"
                data-nav-focusable="true"
                onClick={() =>
                  playMedia({
                    id: entry.itemId,
                    kind: entry.kind,
                    sourceId: entry.sourceId,
                    title: entry.title,
                    subtitle: entry.subtitle,
                    streamUrl: entry.streamUrl,
                    formatHint: entry.formatHint,
                    poster: entry.image,
                    isLive: false,
                    resumePositionSeconds: entry.positionSeconds,
                    seriesId: entry.seriesId,
                    seasonNumber: entry.seasonNumber,
                    episodeNumber: entry.episodeNumber,
                  })
                }
                className="group w-56 shrink-0 text-left"
              >
                <div className="relative aspect-video overflow-hidden rounded-lg border border-white/[0.08] bg-[#12151b]">
                  <MediaArtwork
                    src={entry.image}
                    alt={entry.title}
                    kind="backdrop"
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                  <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
                    <div className="h-full bg-[#3b82f6]" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <p className="mt-2 truncate text-sm font-medium text-[#f3f5f8] group-hover:text-white">
                  {entry.title}
                </p>
                <p className="truncate text-xs text-[#9aa3b2] tabular-nums">
                  {entry.subtitle || `${Math.floor(entry.positionSeconds / 60)}m watched`}
                </p>
              </button>
            );
          })}
        </ContentRail>
      )}

      {/* Live TV Channels Rail */}
      {recentLiveChannels.length > 0 && (
        <ContentRail
          title={history.some((h) => h.kind === 'channel') ? 'Recent Live Channels' : 'Live TV Channels'}
          actionLabel="Open Live Guide"
          onAction={() => setSection('live')}
        >
          {recentLiveChannels.map((ch) => {
            const currentProg = ch.epgId ? currentProgramByEpg.get(ch.epgId) : undefined;
            return (
              <button
                key={ch.id}
                type="button"
                data-nav-focusable="true"
                onClick={() =>
                  playMedia({
                    id: ch.id,
                    kind: 'channel',
                    sourceId: ch.sourceId,
                    title: ch.name,
                    subtitle: currentProg || ch.group,
                    streamUrl: ch.streamUrl,
                    formatHint: ch.formatHint,
                    poster: ch.logo,
                    isLive: true,
                    supportsTimeshift: ch.supportsCatchup,
                    epgId: ch.epgId,
                    channelNumber: ch.number,
                    isSample: ch.isSample,
                  })
                }
                className="group w-60 shrink-0 rounded-lg border border-white/[0.07] bg-[#12151b] p-3 text-left transition-colors hover:border-white/15 hover:bg-[#181c24]"
              >
                <div className="flex items-center gap-3">
                  <MediaArtwork
                    src={ch.logo}
                    alt={ch.name}
                    kind="logo"
                    className="h-11 w-11 shrink-0 rounded-md border border-white/[0.06] object-contain bg-[#0b0d10]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#657083] tabular-nums">
                      <span>CH {ch.number}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{ch.group}</span>
                    </div>
                    <p className="truncate text-sm font-medium text-[#f3f5f8]">{ch.name}</p>
                  </div>
                </div>
                <div className="mt-2.5 flex items-center gap-1.5 border-t border-white/[0.06] pt-2 text-xs text-[#9aa3b2]">
                  <Radio className="h-3 w-3 shrink-0 text-red-400" />
                  <span className="truncate">{currentProg || 'Live broadcast'}</span>
                </div>
              </button>
            );
          })}
        </ContentRail>
      )}

      {/* Movies / VOD Poster Rail */}
      {recentMovies.length > 0 && (
        <ContentRail
          title="Recently Added Movies"
          actionLabel="Browse Movies"
          onAction={() => setSection('vod')}
        >
          {recentMovies.map((item) => (
            <button
              key={item.id}
              type="button"
              data-nav-focusable="true"
              onClick={() => setSelectedVod(item)}
              className="group w-36 shrink-0 text-left sm:w-40"
            >
              <div className="aspect-[2/3] overflow-hidden rounded-lg border border-white/[0.08] bg-[#12151b]">
                <MediaArtwork
                  src={item.poster}
                  alt={item.title}
                  kind="poster"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                />
              </div>
              <p className="mt-2 truncate text-sm font-medium text-[#f3f5f8]">{item.title}</p>
              <p className="truncate text-xs text-[#9aa3b2] tabular-nums">
                {item.year || item.category}
                {item.runtimeMinutes ? ` · ${item.runtimeMinutes}m` : ''}
              </p>
            </button>
          ))}
        </ContentRail>
      )}

      {/* Series Rail */}
      {series.length > 0 && (
        <ContentRail
          title="Series"
          actionLabel="Browse Series"
          onAction={() => setSection('series')}
        >
          {series.slice(0, 14).map((item) => (
            <button
              key={item.id}
              type="button"
              data-nav-focusable="true"
              onClick={() => setSelectedSeries(item)}
              className="group w-36 shrink-0 text-left sm:w-40"
            >
              <div className="aspect-[2/3] overflow-hidden rounded-lg border border-white/[0.08] bg-[#12151b]">
                <MediaArtwork
                  src={item.poster}
                  alt={item.title}
                  kind="poster"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                />
              </div>
              <p className="mt-2 truncate text-sm font-medium text-[#f3f5f8]">{item.title}</p>
              <p className="truncate text-xs text-[#9aa3b2]">
                {item.seasons.length > 0
                  ? `${item.seasons.length} Season${item.seasons.length > 1 ? 's' : ''}`
                  : item.category}
              </p>
            </button>
          ))}
        </ContentRail>
      )}

      {/* Favorites Rail (auto-hidden when empty) */}
      {favorites.length > 0 && (
        <ContentRail
          title="Favorites"
          actionLabel="View All"
          onAction={() => setSection('favorites')}
        >
          {favorites.slice(0, 12).map((fav) => (
            <button
              key={fav.id}
              type="button"
              data-nav-focusable="true"
              onClick={() => {
                if (fav.kind === 'vod') {
                  const found = vod.find((v) => v.id === fav.itemId);
                  if (found) setSelectedVod(found);
                } else if (fav.kind === 'series') {
                  const found = series.find((s) => s.id === fav.itemId);
                  if (found) setSelectedSeries(found);
                } else if (fav.kind === 'channel') {
                  const found = channels.find((c) => c.id === fav.itemId);
                  if (found) {
                    playMedia({
                      id: found.id,
                      kind: 'channel',
                      sourceId: found.sourceId,
                      title: found.name,
                      subtitle: found.group,
                      streamUrl: found.streamUrl,
                      formatHint: found.formatHint,
                      poster: found.logo,
                      isLive: true,
                      supportsTimeshift: found.supportsCatchup,
                      epgId: found.epgId,
                      channelNumber: found.number,
                    });
                  }
                } else if (fav.kind === 'camera') {
                  setSection('cameras');
                }
              }}
              className="group w-48 shrink-0 rounded-lg border border-white/[0.07] bg-[#12151b] p-3 text-left transition-colors hover:border-white/15 hover:bg-[#181c24]"
            >
              <div className="flex items-center gap-3">
                <MediaArtwork
                  src={fav.image}
                  alt={fav.title}
                  kind="logo"
                  className="h-10 w-10 shrink-0 rounded-md object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[#f3f5f8]">{fav.title}</p>
                  <p className="truncate text-xs capitalize text-[#9aa3b2]">{fav.kind}</p>
                </div>
              </div>
            </button>
          ))}
        </ContentRail>
      )}

      {/* Cameras Quick Strip (auto-hidden if no cameras) */}
      {cameras.length > 0 && (
        <ContentRail
          title="Cameras"
          actionLabel="Open Camera Wall"
          onAction={() => setSection('cameras')}
        >
          {cameras.map((cam) => (
            <button
              key={cam.id}
              type="button"
              data-nav-focusable="true"
              onClick={() => setSection('cameras')}
              className="group w-56 shrink-0 text-left"
            >
              <div className="relative aspect-video overflow-hidden rounded-lg border border-white/[0.08] bg-[#12151b]">
                <MediaArtwork
                  src={cam.previewImage}
                  alt={cam.name}
                  kind="backdrop"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                <div className="absolute bottom-2 left-2.5 flex items-center gap-1.5 text-[11px] font-medium text-[#f3f5f8]">
                  <Camera className="h-3.5 w-3.5 text-[#3b82f6]" />
                  <span>{cam.connectionType.toUpperCase()}</span>
                </div>
              </div>
              <p className="mt-2 truncate text-sm font-medium text-[#f3f5f8]">{cam.name}</p>
              <p className="truncate text-xs text-[#9aa3b2]">
                {cam.description || 'Click to open multi-camera console'}
              </p>
            </button>
          ))}
        </ContentRail>
      )}

      {/* Subtle sample-pack note if demo source is active */}
      {sources.some((s) => s.isSamplePack && s.enabled) && (
        <div className="px-4 lg:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#12151b] px-4 py-3 text-xs text-[#9aa3b2]">
            <span>
              Showing built-in <strong className="font-medium text-[#f3f5f8]">Open Media Demo Pack</strong> (public HLS, DASH, and Creative Commons streams) alongside your added sources.
            </span>
            <button
              type="button"
              onClick={() => setSection('sources')}
              className="font-medium text-[#3b82f6] hover:underline whitespace-nowrap"
            >
              Manage Sources
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
