import { Clock, Film, Heart, Play, RotateCcw, Search, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { VodItem } from '../../types/media';
import { MediaArtwork } from '../ui/MediaArtwork';

export const VodView: React.FC = () => {
  const { vod, history, setSelectedVod } = useApp();
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'title' | 'year'>('recent');

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of vod) set.add(item.category);
    return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [vod]);

  const progressByVodId = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of history) {
      if (h.kind === 'vod' && h.durationSeconds > 0) {
        map.set(h.itemId, Math.min(100, Math.round((h.positionSeconds / h.durationSeconds) * 100)));
      }
    }
    return map;
  }, [history]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = vod.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      if (q) {
        return (
          item.title.toLowerCase().includes(q) ||
          (item.genre || '').toLowerCase().includes(q) ||
          (item.year || '').includes(q)
        );
      }
      return true;
    });

    if (sortBy === 'title') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (sortBy === 'year') {
      return [...list].sort((a, b) => (b.year || '').localeCompare(a.year || ''));
    }
    return [...list].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  }, [vod, selectedCategory, searchQuery, sortBy]);

  return (
    <div className="space-y-6 p-4 lg:p-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#f3f5f8]">Movies / VOD</h1>
          <p className="mt-0.5 text-xs text-[#9aa3b2] tabular-nums">
            {filtered.length} titles available across enabled sources
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-64 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#657083]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search movies, genres, year..."
              className="h-9 w-full rounded-lg border border-white/10 bg-[#12151b] pl-9 pr-3 text-xs text-[#f3f5f8] placeholder-[#657083] focus:border-[#3b82f6] focus:outline-none"
            />
          </div>

          <select
            aria-label="Sort movies"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'title' | 'year')}
            className="h-9 rounded-lg border border-white/10 bg-[#12151b] px-3 text-xs font-medium text-[#f3f5f8]"
          >
            <option value="recent">Recently Added</option>
            <option value="title">Title A–Z</option>
            <option value="year">Release Year</option>
          </select>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-white/[0.07] pb-3">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              selectedCategory === cat
                ? 'bg-[#3b82f6] text-white'
                : 'bg-[#12151b] text-[#9aa3b2] hover:bg-[#181c24] hover:text-[#f3f5f8]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Poster Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-white/[0.07] bg-[#12151b] p-12 text-center">
          <Film className="mx-auto h-8 w-8 text-[#657083]" />
          <p className="mt-3 text-sm font-medium text-[#f3f5f8]">No movies found</p>
          <p className="mt-1 text-xs text-[#9aa3b2]">
            Adjust your filter or add an Xtream Codes / M3U VOD source in Source Manager.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {filtered.map((item) => {
            const pct = progressByVodId.get(item.id) || 0;
            return (
              <button
                key={item.id}
                type="button"
                data-nav-focusable="true"
                onClick={() => setSelectedVod(item)}
                className="group text-left"
              >
                <div className="relative aspect-[2/3] overflow-hidden rounded-lg border border-white/[0.08] bg-[#12151b]">
                  <MediaArtwork
                    src={item.poster}
                    alt={item.title}
                    kind="poster"
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  {pct > 2 && (
                    <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/60">
                      <div className="h-full bg-[#3b82f6]" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </div>
                <p className="mt-2 truncate text-sm font-medium text-[#f3f5f8]">{item.title}</p>
                <p className="truncate text-xs text-[#9aa3b2] tabular-nums">
                  {[item.year, item.runtimeMinutes ? `${item.runtimeMinutes}m` : undefined, item.rating]
                    .filter(Boolean)
                    .join(' · ') || item.category}
                </p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const VodDetailModal: React.FC<{ item: VodItem; onClose: () => void }> = ({
  item,
  onClose,
}) => {
  const { vod, history, playMedia, toggleFavorite, isFavorite, setSelectedVod } = useApp();
  const fav = isFavorite('vod', item.id);

  const savedEntry = history.find((h) => h.kind === 'vod' && h.itemId === item.id);
  const canResume =
    savedEntry &&
    savedEntry.positionSeconds > 5 &&
    (!savedEntry.durationSeconds || savedEntry.positionSeconds < savedEntry.durationSeconds * 0.94);

  const related = useMemo(
    () =>
      vod
        .filter((v) => v.id !== item.id && (v.category === item.category || v.genre === item.genre))
        .slice(0, 6),
    [vod, item]
  );

  const launchPlay = (resume: boolean) => {
    onClose();
    playMedia({
      id: item.id,
      kind: 'vod',
      sourceId: item.sourceId,
      title: item.title,
      subtitle: [item.year, item.genre || item.category].filter(Boolean).join(' · '),
      streamUrl: item.streamUrl,
      formatHint: item.formatHint,
      poster: item.poster,
      isLive: false,
      resumePositionSeconds: resume && savedEntry ? savedEntry.positionSeconds : 0,
      isSample: item.isSample,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="relative max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-white/10 bg-[#12151b]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close movie details"
          className="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-lg bg-black/70 text-white hover:bg-black"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Backdrop banner */}
        <div className="relative h-56 sm:h-72 w-full bg-[#0b0d10]">
          <MediaArtwork
            src={item.backdrop || item.poster}
            alt={item.title}
            kind="backdrop"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#12151b] via-[#12151b]/55 to-transparent" />
        </div>

        <div className="relative -mt-20 px-5 pb-6 sm:px-7">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
            <div className="w-32 shrink-0 overflow-hidden rounded-lg border border-white/15 bg-[#0b0d10] shadow-xl sm:w-40">
              <MediaArtwork
                src={item.poster}
                alt={item.title}
                kind="poster"
                className="aspect-[2/3] w-full object-cover"
              />
            </div>

            <div className="flex-1 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#9aa3b2]">
                {item.isSample && (
                  <>
                    <span className="font-medium text-[#3b82f6]">Sample Open Media</span>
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
                {item.runtimeMinutes && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="h-3.5 w-3.5" />
                      {item.runtimeMinutes} min
                    </span>
                  </>
                )}
                {item.rating && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{item.rating}</span>
                  </>
                )}
              </div>

              <h2 className="text-2xl font-bold tracking-tight text-[#f3f5f8] sm:text-3xl">
                {item.title}
              </h2>

              {item.genre && <p className="text-xs text-[#9aa3b2]">{item.genre}</p>}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                {canResume ? (
                  <>
                    <button
                      type="button"
                      onClick={() => launchPlay(true)}
                      className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#3b82f6] px-5 text-sm font-medium text-white hover:bg-[#2563eb]"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      <span className="tabular-nums">
                        Resume ({Math.floor(savedEntry!.positionSeconds / 60)}:
                        {String(savedEntry!.positionSeconds % 60).padStart(2, '0')})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => launchPlay(false)}
                      className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/15 bg-[#181c24] px-4 text-sm font-medium text-[#f3f5f8] hover:bg-[#1f242f]"
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>Start Over</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => launchPlay(false)}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#3b82f6] px-5 text-sm font-medium text-white hover:bg-[#2563eb]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>Play Movie</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    void toggleFavorite({
                      itemId: item.id,
                      kind: 'vod',
                      sourceId: item.sourceId,
                      title: item.title,
                      subtitle: item.year || item.category,
                      image: item.poster,
                    })
                  }
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/15 bg-[#181c24] px-4 text-sm font-medium text-[#f3f5f8] hover:bg-[#1f242f]"
                >
                  <Heart className={`h-4 w-4 ${fav ? 'fill-amber-400 text-amber-400' : ''}`} />
                  <span>{fav ? 'Favorited' : 'Favorite'}</span>
                </button>
              </div>
            </div>
          </div>

          {item.description && (
            <div className="mt-6 border-t border-white/[0.07] pt-4">
              <h3 className="text-xs font-semibold tracking-wide text-[#9aa3b2]">Synopsis</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#f3f5f8]/90">{item.description}</p>
            </div>
          )}

          {related.length > 0 && (
            <div className="mt-6 border-t border-white/[0.07] pt-4">
              <h3 className="mb-3 text-xs font-semibold tracking-wide text-[#9aa3b2]">
                Related in {item.category}
              </h3>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                {related.map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => setSelectedVod(rel)}
                    className="group text-left"
                  >
                    <div className="aspect-[2/3] overflow-hidden rounded-md border border-white/10 bg-[#0b0d10]">
                      <MediaArtwork
                        src={rel.poster}
                        alt={rel.title}
                        kind="poster"
                        className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform"
                      />
                    </div>
                    <p className="mt-1.5 truncate text-xs font-medium text-[#f3f5f8]">{rel.title}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
