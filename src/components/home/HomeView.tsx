import { Camera, ChevronRight, FolderPlus, Play, SlidersHorizontal, Tv } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { channelNumberLabel, channelTarget } from '../../media/channels';
import { resolveHomeWidgets, type HomeLayout, type HomeWidgetId } from '../../media/homeLayout';
import { PosterRows } from '../ui/Rows';
import { categoryRows, categoryScores, pickForYou } from '../../media/recommend';
import { MediaArtwork } from '../ui/MediaArtwork';
import { CustomizeHome } from './CustomizeHome';
import { WelcomeView } from '../welcome/WelcomeView';
import { useRecording } from '../../recording/RecordingContext';

interface RailProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}

const ContentRail: React.FC<RailProps> = ({ title, actionLabel, onAction, children }) => {
  const row = React.useRef<HTMLDivElement>(null);
  const page = (dir: number) => row.current?.scrollBy({ left: dir * row.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
  <section className="group/rail relative space-y-3" aria-label={title}>
    {([-1, 1] as const).map((dir) => (
      // Mouse only: touch screens swipe.
      <button key={dir} type="button" tabIndex={-1} aria-label={dir < 0 ? `Scroll ${title} back` : `Scroll ${title} forward`} onClick={() => page(dir)}
        className={`absolute top-1/2 z-10 h-16 w-8 text-3xl text-label opacity-0 drop-shadow group-hover/rail:opacity-100 [@media(pointer:coarse)]:hidden ${dir < 0 ? 'left-0' : 'right-0'}`}>
        {dir < 0 ? '‹' : '›'}
      </button>
    ))}
    <div className="flex items-center justify-between px-4 lg:px-6">
      <h2 className="text-base font-semibold tracking-tight text-label lg:text-lg">{title}</h2>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex min-h-[44px] items-center gap-1 text-xs font-medium whitespace-nowrap text-label-2 transition-colors hover:text-label"
        >
          <span>{actionLabel}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
    <div ref={row} className="rail no-scrollbar flex gap-3.5 overflow-x-auto px-4 pb-1 lg:px-6">{children}</div>
  </section>
  );
};

const posterCard = 'group w-32 shrink-0 text-left sm:w-36';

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
    settings,
    capabilities,
    updateSettings,
    playMedia,
    resolveHistoryTarget,
    setSection,
    setSelectedVod,
    setSelectedSeries,
  } = useApp();
  const [customizing, setCustomizing] = useState(false);
  const { sessions } = useRecording();

  // A banner only when there is artwork to show. A name on a blank panel is not a banner.
  const [seed] = useState(Math.random);
  const scores = useMemo(() => categoryScores(history, [...vod, ...series]), [history, vod, series]);
  // A different film each visit, drawn from the most watched category when there is one.
  const featuredVod = useMemo(() => {
    const art = vod.filter((v) => v.backdrop || v.poster);
    const top = categoryRows(art, scores)[0];
    const pool = top && scores.get(top[0]) ? top[1] : art;
    return pool[Math.floor(seed * pool.length)] ?? null;
  }, [vod, scores, seed]);
  const picks = useMemo(() => categoryRows(vod, scores).slice(0, 8), [vod, scores]);

  // Everything watched, newest first; a show appears once, at its latest episode.
  const watched = useMemo(() => {
    const shows = new Set<string>();
    return history
      .filter((h) => {
        const key = h.seriesId ?? h.id;
        if (shows.has(key)) return false;
        shows.add(key);
        return true;
      })
      .map((entry) => ({ entry, target: resolveHistoryTarget(entry) }))
      .filter((row) => row.target !== null)
      .slice(0, 30);
  }, [history, resolveHistoryTarget]);

  const forYou = useMemo(() => {
    const titles = [
      ...vod.map((v) => ({ id: v.id, category: v.category, addedAt: v.addedAt, title: v.title, poster: v.poster, open: () => setSelectedVod(v) })),
      ...series.map((s) => ({ id: s.id, category: s.category, addedAt: undefined, title: s.title, poster: s.poster, open: () => setSelectedSeries(s) })),
    ];
    return pickForYou(history, titles);
  }, [history, vod, series, setSelectedVod, setSelectedSeries]);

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

  // Real viewing history only. Nothing is invented to fill the space.
  const recentChannels = useMemo(() => {
    const byId = new Map(channels.map((c) => [c.id, c]));
    return history
      .filter((h) => h.kind === 'channel')
      .map((h) => byId.get(h.itemId))
      .filter((c): c is NonNullable<typeof c> => Boolean(c))
      .slice(0, 12);
  }, [history, channels]);

  const recentMovies = useMemo(() => [...vod].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).slice(0, 14), [vod]);

  const now = Date.now();
  const currentProgramByEpg = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of epg) if (p.start <= now && p.end >= now) map.set(p.channelEpgId, p.title);
    return map;
  }, [epg, now]);

  const available: HomeWidgetId[] = [];
  if (featuredVod) available.push('featured');
  if (watched.length > 0) available.push('history');
  if (forYou.length > 0) available.push('forYou');
  if (continueWatching.length > 0) available.push('continue');
  if (recentChannels.length > 0) available.push('recentChannels');
  if (favorites.length > 0) available.push('favorites');
  if (vod.length > 0) available.push('movies');
  if (series.length > 0) available.push('series');
  if (cameras.length > 0) available.push('cameras');

  const widgets = resolveHomeWidgets(available, settings.homeWidgets);
  const visible = widgets.filter((w) => !w.hidden);

  const saveLayout = (layout: HomeLayout | undefined) => void updateSettings({ homeWidgets: layout });

  if (sources.length === 0 && cameras.length === 0 && sessions.length === 0) return <WelcomeView />;

  if (capabilities.contentSections === 0) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-20 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl border border-white/10 bg-surface">
          <Tv className="h-7 w-7 text-accent-text" />
        </div>
        <h1 className="sr-only">Nothing to show yet</h1>
        <p className="mt-2 text-sm leading-relaxed text-label-2">
          TVMate plays what you give it. Add a playlist, a provider account or a single link to get started.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setSection('add')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-label px-4 text-sm font-medium text-canvas hover:opacity-85"
          >
            <FolderPlus className="h-4 w-4" />
            Add a link
          </button>
          <button
            type="button"
            onClick={() => setSection('sources')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-white/10 bg-surface px-4 text-sm font-medium text-label hover:bg-hover"
          >
            Add a source
          </button>
        </div>
      </div>
    );
  }

  const renderWidget = (id: HomeWidgetId): React.ReactNode => {
    switch (id) {
      case 'featured':
        return featuredVod ? (
          <section data-hero aria-label="Featured" className="relative overflow-hidden border-b border-white/[0.07] bg-inset">
            <div className="relative h-[420px] overflow-hidden sm:h-[340px] lg:h-[390px]">
              <MediaArtwork
                src={featuredVod.backdrop || featuredVod.poster}
                alt=""
                kind="backdrop"
                className={`hero-drift absolute inset-0 h-full w-full object-cover opacity-80 ${featuredVod.backdrop ? '' : 'max-sm:blur-2xl max-sm:opacity-40'}`}
              />
              {!featuredVod.backdrop && featuredVod.poster && (
                <img src={featuredVod.poster} alt="" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.hidden = true; }} className="absolute left-1/2 top-4 h-56 -translate-x-1/2 rounded-lg shadow-2xl sm:hidden" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-canvas via-canvas/50 to-transparent" />
              <div data-hero-content className="absolute inset-0 flex items-end p-5 lg:p-8">
                <div className="max-w-2xl">
                  <p className="text-xs text-label-2">
                    {[featuredVod.category, featuredVod.year, featuredVod.runtimeMinutes ? `${featuredVod.runtimeMinutes} min` : undefined]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <h2 className="mt-1.5 text-3xl font-bold tracking-tight text-label lg:text-4xl">{featuredVod.title}</h2>
                  {featuredVod.description && <p className="mt-2 line-clamp-2 text-sm text-label-2">{featuredVod.description}</p>}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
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
                          drm: featuredVod.drm,
                        })
                      }
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-label px-5 text-sm font-medium text-canvas hover:opacity-85"
                    >
                      <Play className="h-4 w-4" /> Play
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedVod(featuredVod)}
                      className="inline-flex min-h-[44px] items-center rounded-lg border border-white/15 px-4 text-sm font-medium text-label hover:bg-white/5"
                    >
                      Details
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        ) : null;

      case 'history':
        return (
          <ContentRail title="History">
            {watched.map(({ entry, target }) => (
              <button key={entry.id} type="button" data-nav-focusable="true" onClick={() => target && playMedia(target)} className={posterCard}>
                <div className="aspect-[2/3] overflow-hidden rounded-lg bg-surface">
                  <MediaArtwork src={entry.image} alt="" kind={entry.kind === 'channel' ? 'logo' : 'poster'} className={`h-full w-full ${entry.kind === 'channel' ? 'object-contain p-3' : 'object-cover'}`} />
                </div>
                <p className="mt-2 truncate text-sm font-medium text-label">{entry.title}</p>
                {entry.subtitle && <p className="truncate text-xs text-label-2">{entry.subtitle}</p>}
              </button>
            ))}
          </ContentRail>
        );

      case 'forYou':
        return (
          <ContentRail title="For you">
            {forYou.map((item) => (
              <button key={item.id} type="button" data-nav-focusable="true" onClick={item.open} className={posterCard}>
                <div className="aspect-[2/3] overflow-hidden rounded-lg bg-surface">
                  <MediaArtwork src={item.poster} alt="" kind="poster" className="h-full w-full object-cover" />
                </div>
                <p className="mt-2 truncate text-sm font-medium text-label">{item.title}</p>
              </button>
            ))}
          </ContentRail>
        );

      case 'continue':
        return (
          <ContentRail title="Continue watching">
            {continueWatching.map((entry) => {
              const pct = entry.durationSeconds > 0 ? Math.min(100, Math.round((entry.positionSeconds / entry.durationSeconds) * 100)) : 0;
              const target = resolveHistoryTarget(entry);
              return (
                <button
                  key={entry.id}
                  type="button"
                  data-nav-focusable="true"
                  disabled={!target}
                  onClick={() => target && playMedia(target)}
                  className="group w-56 shrink-0 text-left disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <div className="relative aspect-video overflow-hidden rounded-lg bg-surface">
                    <MediaArtwork src={entry.image} alt="" kind="backdrop" className="h-full w-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                    <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
                      <div className="h-full bg-accent-text" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <p className="mt-2 truncate text-sm font-medium text-label">{entry.title}</p>
                  <p className="truncate text-xs tabular-nums text-label-2">{entry.subtitle || `${Math.floor(entry.positionSeconds / 60)}m watched`}</p>
                </button>
              );
            })}
          </ContentRail>
        );

      case 'recentChannels':
        return (
          <ContentRail title="Recent channels" actionLabel="All channels" onAction={() => setSection('live')}>
            {recentChannels.map((ch) => {
              const number = channelNumberLabel(ch);
              const programme = ch.epgId ? currentProgramByEpg.get(ch.epgId) : undefined;
              return (
                <button
                  key={ch.id}
                  type="button"
                  data-nav-focusable="true"
                  onClick={() => playMedia(channelTarget(ch, programme))}
                  className="group flex w-56 shrink-0 items-center gap-3 rounded-lg py-1 text-left hover:bg-white/[0.03]"
                >
                  {capabilities.hasLogos && (
                    <MediaArtwork src={ch.logo} alt="" kind="logo" className="h-11 w-11 shrink-0 rounded-md bg-elevated object-contain" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-label">
                      {number && <span className="mr-1.5 font-normal tabular-nums text-label-3">{number}</span>}
                      {ch.name}
                    </span>
                    {(programme || ch.group) && <span className="block truncate text-xs text-label-2">{programme || ch.group}</span>}
                  </span>
                </button>
              );
            })}
          </ContentRail>
        );

      case 'favorites':
        return (
          <ContentRail title="Favorites">
            {favorites.slice(0, 16).map((f) => (
              <button
                key={f.id}
                type="button"
                data-nav-focusable="true"
                onClick={() => {
                  if (f.kind === 'channel') {
                    const ch = channels.find((c) => c.id === f.itemId);
                    if (ch) playMedia(channelTarget(ch));
                  } else if (f.kind === 'vod') {
                    const v = vod.find((x) => x.id === f.itemId);
                    if (v) setSelectedVod(v);
                  } else if (f.kind === 'series') {
                    const s = series.find((x) => x.id === f.itemId);
                    if (s) setSelectedSeries(s);
                  } else {
                    setSection('cameras');
                  }
                }}
                className={f.kind === 'channel' || f.kind === 'camera' ? 'w-44 shrink-0 rounded-lg px-1 py-2 text-left hover:bg-white/[0.03]' : posterCard}
              >
                {f.kind === 'vod' || f.kind === 'series' ? (
                  <>
                    <div className="aspect-[2/3] overflow-hidden rounded-lg bg-surface">
                      <MediaArtwork src={f.image} alt="" kind="poster" className="h-full w-full object-cover" />
                    </div>
                    <p className="mt-2 truncate text-sm font-medium text-label">{f.title}</p>
                  </>
                ) : (
                  <>
                    <p className="truncate text-sm font-medium text-label">{f.title}</p>
                    {f.subtitle && <p className="truncate text-xs text-label-2">{f.subtitle}</p>}
                  </>
                )}
              </button>
            ))}
          </ContentRail>
        );

      case 'movies':
        return (
          <ContentRail title="Recently added movies" actionLabel="All movies" onAction={() => setSection('vod')}>
            {recentMovies.map((m) => (
              <button key={m.id} type="button" data-nav-focusable="true" onClick={() => setSelectedVod(m)} className={posterCard}>
                <div className="aspect-[2/3] overflow-hidden rounded-lg bg-surface">
                  <MediaArtwork src={m.poster} alt="" kind="poster" className="h-full w-full object-cover" />
                </div>
                <p className="mt-2 truncate text-sm font-medium text-label">{m.title}</p>
                {m.year && <p className="text-xs tabular-nums text-label-2">{m.year}</p>}
              </button>
            ))}
          </ContentRail>
        );

      case 'series':
        return (
          <ContentRail title="Series" actionLabel="All series" onAction={() => setSection('series')}>
            {series.slice(0, 14).map((s) => (
              <button key={s.id} type="button" data-nav-focusable="true" onClick={() => setSelectedSeries(s)} className={posterCard}>
                <div className="aspect-[2/3] overflow-hidden rounded-lg bg-surface">
                  <MediaArtwork src={s.poster} alt="" kind="poster" className="h-full w-full object-cover" />
                </div>
                <p className="mt-2 truncate text-sm font-medium text-label">{s.title}</p>
              </button>
            ))}
          </ContentRail>
        );

      case 'cameras':
        return (
          <ContentRail title="Cameras" actionLabel="Camera wall" onAction={() => setSection('cameras')}>
            {cameras.slice(0, 10).map((c) => (
              <button
                key={c.id}
                type="button"
                data-nav-focusable="true"
                onClick={() => setSection('cameras')}
                className="flex w-48 shrink-0 items-center gap-3 rounded-lg px-1 py-2 text-left hover:bg-white/[0.03]"
              >
                <Camera className="h-4 w-4 shrink-0 text-label-3" aria-hidden="true" />
                <span className="truncate text-sm font-medium text-label">{c.name}</span>
              </button>
            ))}
          </ContentRail>
        );
    }
  };

  return (
    <div className="space-y-8 pb-8">
      {visible.map((w) => (
        <React.Fragment key={w.id}>{renderWidget(w.id)}</React.Fragment>
      ))}

      {picks.length > 0 && <PosterRows rows={picks} onOpen={setSelectedVod} />}

      {visible.length === 0 && (
        <p className="px-6 pt-12 text-center text-sm text-label-2">Everything on Home is hidden.</p>
      )}

      {/* Only offered when there is something to arrange. */}
      {widgets.length >= 2 || (widgets.length > 0 && visible.length === 0) ? (
        <div className="flex justify-center px-4">
          <button
            type="button"
            onClick={() => setCustomizing(true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-sm text-label-2 transition-colors hover:bg-white/5 hover:text-label"
          >
            <SlidersHorizontal className="h-4 w-4" /> Customize Home
          </button>
        </div>
      ) : null}

      {customizing && <CustomizeHome widgets={widgets} onChange={saveLayout} onClose={() => setCustomizing(false)} />}
    </div>
  );
};
