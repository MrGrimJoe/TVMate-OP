import { Heart, Layers, Loader2, Play, Search, X } from 'lucide-react';
import { VirtualGrid } from '../ui/virtual';
import React, { useEffect, useMemo, useState } from 'react';
import { resolveSourceSecret } from '../../adapters/sourceRegistry';
import { fetchXtreamSeriesSeasons } from '../../adapters/xtreamAdapter';
import { useApp } from '../../context/AppContext';
import type { Episode, PlaybackTarget, Season, SeriesItem } from '../../types/media';
import { MediaArtwork } from '../ui/MediaArtwork';

export const SeriesView: React.FC = () => {
  const { series, setSelectedSeries } = useApp();
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const s of series) set.add(s.category);
    return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [series]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return series.filter((s) => {
      if (selectedCategory !== 'All' && s.category !== selectedCategory) return false;
      if (q) {
        return (
          s.title.toLowerCase().includes(q) ||
          (s.genre || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [series, selectedCategory, searchQuery]);

  return (
    <div className="space-y-6 p-4 lg:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-label">Series</h1>
          <p className="mt-0.5 text-xs text-label-2 tabular-nums">
            {filtered.length} series available across enabled sources
          </p>
        </div>

        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-label-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search series..."
            className="h-9 w-full rounded-lg border border-white/10 bg-surface pl-9 pr-3 text-xs text-label placeholder:text-label-3 focus:border-accent-text focus:outline-none"
          />
        </div>
      </div>

      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-white/[0.07] pb-3">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              selectedCategory === cat
                ? 'bg-accent text-white'
                : 'bg-surface text-label-2 hover:bg-elevated hover:text-label'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-white/[0.07] bg-surface p-12 text-center">
          <Layers className="mx-auto h-8 w-8 text-label-3" />
          <p className="mt-3 text-sm font-medium text-label">No series found</p>
          <p className="mt-1 text-xs text-label-2">
            Add an Xtream Codes source with series catalogs or enable the Open Media Demo Pack.
          </p>
        </div>
      ) : (
        <VirtualGrid
          items={filtered}
          getKey={(item) => item.id}
          label="Series"
          posterRatio={2 / 3}
          captionHeight={48}
          renderItem={(item) => (
            <button
              type="button"
              data-nav-focusable="true"
              onClick={() => setSelectedSeries(item)}
              className="group block w-full min-w-0 text-left"
            >
              <div className="aspect-[2/3] overflow-hidden rounded-lg border border-white/[0.08] bg-surface">
                <MediaArtwork
                  src={item.poster}
                  alt={item.title}
                  kind="poster"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                />
              </div>
              <p className="mt-2 truncate text-sm font-medium text-label">{item.title}</p>
              <p className="truncate text-xs text-label-2 tabular-nums">
                {item.seasons.length > 0
                  ? `${item.seasons.length} Season${item.seasons.length > 1 ? 's' : ''}`
                  : item.category}
                {item.year ? ` · ${item.year}` : ''}
              </p>
            </button>
          )}
        />
      )}
    </div>
  );
};

export const SeriesDetailModal: React.FC<{ item: SeriesItem; onClose: () => void }> = ({
  item,
  onClose,
}) => {
  const { sources, history, playMedia, toggleFavorite, isFavorite, cacheSeriesSeasons } = useApp();
  const [seasons, setSeasons] = useState<Season[]>(item.seasons);
  const [loadingSeasons, setLoadingSeasons] = useState(false);
  const [seasonError, setSeasonError] = useState('');
  const [activeSeasonNum, setActiveSeasonNum] = useState<number>(
    item.seasons[0]?.seasonNumber || 1
  );

  const fav = isFavorite('series', item.id);

  // Lazy-fetch Xtream seasons if empty
  useEffect(() => {
    if (item.seasons.length > 0) {
      setSeasons(item.seasons);
      setActiveSeasonNum(item.seasons[0].seasonNumber);
      return;
    }

    const src = sources.find((s) => s.id === item.sourceId);
    if (src?.type !== 'xtream' || !src.url || !src.username) return;

    const numericId = item.id.split('_xt_series_')[1];
    if (!numericId) return;

    let cancelled = false;
    setLoadingSeasons(true);
    setSeasonError('');

    resolveSourceSecret(src)
      .then((password) =>
        fetchXtreamSeriesSeasons(src.id, numericId, {
          portalUrl: src.url!,
          username: src.username!,
          password,
        })
      )
      .then(async (fetched) => {
        if (cancelled) return;
        setSeasons(fetched);
        if (fetched[0]) setActiveSeasonNum(fetched[0].seasonNumber);
        // Keep what was fetched so episodes can be resumed from history later.
        await cacheSeriesSeasons(item.id, fetched);
      })
      .catch((err) => {
        if (!cancelled) setSeasonError(err instanceof Error ? err.message : 'Unable to load episodes.');
      })
      .finally(() => {
        if (!cancelled) setLoadingSeasons(false);
      });

    return () => {
      cancelled = true;
    };
  // Re-run only when the selected show (or its cached seasons) changes, not on every context update.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.seasons.length, sources.length]);

  const activeSeason = seasons.find((s) => s.seasonNumber === activeSeasonNum) || seasons[0];

  const episodeHistoryMap = useMemo(() => {
    const map = new Map<string, { positionSeconds: number; durationSeconds: number }>();
    for (const h of history) {
      if (h.kind === 'episode') {
        map.set(h.itemId, {
          positionSeconds: h.positionSeconds,
          durationSeconds: h.durationSeconds,
        });
      }
    }
    return map;
  }, [history]);

  const playEpisode = (ep: Episode) => {
    const target: PlaybackTarget = {
      id: ep.id,
      kind: 'episode',
      sourceId: item.sourceId,
      title: `${item.title} — S${ep.seasonNumber}E${ep.episodeNumber}`,
      subtitle: ep.title,
      streamUrl: ep.streamUrl,
      formatHint: ep.formatHint,
      poster: ep.thumbnail || item.poster,
      isLive: false,
      seriesId: item.id,
      seasonNumber: ep.seasonNumber,
      episodeNumber: ep.episodeNumber,
      isSample: item.isSample,
    };
    onClose();
    playMedia(target);
  };

  const firstPlayable = activeSeason?.episodes[0] || seasons[0]?.episodes[0];

  return (
    <div
      role="dialog" aria-modal="true" aria-label="Series details"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="relative max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-white/10 bg-surface"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close series details"
          className="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-lg bg-black/70 text-white hover:bg-black"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Series Header */}
        <div className="flex flex-col gap-5 border-b border-white/[0.07] p-5 sm:flex-row sm:p-7">
          <div className="w-32 shrink-0 overflow-hidden rounded-lg border border-white/15 bg-canvas sm:w-40">
            <MediaArtwork
              src={item.poster}
              alt={item.title}
              kind="poster"
              className="aspect-[2/3] w-full object-cover"
            />
          </div>

          <div className="flex-1 space-y-2.5 pr-8">
            <div className="flex flex-wrap items-center gap-2 text-xs text-label-2">
              {item.isSample && (
                <>
                  <span className="font-medium text-accent-text">Sample Open Media</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>{item.category}</span>
              {item.year && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{item.year}</span>
                </>
              )}
              {seasons.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{seasons.length} Seasons</span>
                </>
              )}
            </div>

            <h2 className="text-2xl font-bold tracking-tight text-label">{item.title}</h2>

            {item.description && (
              <p className="text-sm leading-relaxed text-label-2">{item.description}</p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {firstPlayable && (
                <button
                  type="button"
                  onClick={() => playEpisode(firstPlayable)}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-5 text-sm font-medium text-white hover:bg-accent-pressed"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Play S{firstPlayable.seasonNumber}E{firstPlayable.episodeNumber}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  void toggleFavorite({
                    itemId: item.id,
                    kind: 'series',
                    sourceId: item.sourceId,
                    title: item.title,
                    subtitle: item.category,
                    image: item.poster,
                  })
                }
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/15 bg-elevated px-4 text-sm font-medium text-label hover:bg-hover"
              >
                <Heart className={`h-4 w-4 ${fav ? 'fill-amber-400 text-amber-400' : ''}`} />
                <span>{fav ? 'Favorited' : 'Favorite'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Seasons & Episodes */}
        <div className="p-5 sm:p-7 space-y-4">
          {loadingSeasons ? (
            <div className="flex items-center gap-2 py-8 text-sm text-label-2">
              <Loader2 className="h-4 w-4 animate-spin text-accent-text" />
              <span>Loading seasons and episodes from provider...</span>
            </div>
          ) : seasonError ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
              {seasonError}
            </div>
          ) : seasons.length === 0 ? (
            <p className="text-xs text-label-3">No episodes available for this series.</p>
          ) : (
            <>
              <div className="no-scrollbar flex items-center gap-2 overflow-x-auto border-b border-white/[0.07] pb-3">
                {seasons.map((s) => (
                  <button
                    key={s.seasonNumber}
                    type="button"
                    onClick={() => setActiveSeasonNum(s.seasonNumber)}
                    className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      activeSeason?.seasonNumber === s.seasonNumber
                        ? 'bg-accent text-white'
                        : 'bg-elevated text-label-2 hover:text-white'
                    }`}
                  >
                    {s.title} ({s.episodes.length})
                  </button>
                ))}
              </div>

              <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.07] bg-inset">
                {activeSeason?.episodes.map((ep) => {
                  const prog = episodeHistoryMap.get(ep.id);
                  const pct =
                    prog && prog.durationSeconds > 0
                      ? Math.min(100, Math.round((prog.positionSeconds / prog.durationSeconds) * 100))
                      : 0;

                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => playEpisode(ep)}
                      className="flex w-full items-center gap-4 p-3.5 text-left transition-colors hover:bg-white/[0.03]"
                    >
                      <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded border border-white/10 bg-surface">
                        <MediaArtwork
                          src={ep.thumbnail || item.poster}
                          alt={ep.title}
                          kind="backdrop"
                          className="h-full w-full object-cover"
                        />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/35">
                          <Play className="h-5 w-5 fill-white text-white" />
                        </div>
                        {pct > 2 && (
                          <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20">
                            <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-medium text-label">
                            <span className="mr-2 font-[var(--font-mono)] text-xs text-label-3 tabular-nums">
                              E{String(ep.episodeNumber).padStart(2, '0')}
                            </span>
                            {ep.title}
                          </p>
                          {ep.runtimeMinutes && (
                            <span className="shrink-0 font-[var(--font-mono)] text-xs text-label-3 tabular-nums">
                              {ep.runtimeMinutes}m
                            </span>
                          )}
                        </div>
                        {ep.description && (
                          <p className="mt-1 line-clamp-2 text-xs text-label-2">
                            {ep.description}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
