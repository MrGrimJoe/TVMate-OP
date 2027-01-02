import { Clock, Heart, Play, RotateCcw, X } from 'lucide-react';
import { PosterGrid, PosterRows } from '../ui/Rows';
import { categoryRows, categoryScores } from '../../media/recommend';
import React, { useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import type { VodItem } from '../../types/media';
import { MediaArtwork } from '../ui/MediaArtwork';

export const VodView: React.FC = () => {
  const { vod, history, setSelectedVod } = useApp();
  // With no categories to tell titles apart, a grid shows more than one long sliding row.
  const flat = useMemo(
    () => (new Set(vod.map((v) => v.category)).size > 1 ? null : [...vod].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))),
    [vod]
  );
  const rows = useMemo(() => {
    if (!vod.length) return [];
    const recent = [...vod].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).slice(0, 300);
    return [['Recently added', recent] as [string, VodItem[]], ...categoryRows(vod, categoryScores(history, vod))];
  }, [vod, history]);

  return (
    <div className="py-4">
      <h1 className="sr-only">Movies</h1>
      {!vod.length ? <p className="p-12 text-center text-sm text-label-2">No movies yet.</p>
        : flat ? <PosterGrid items={flat} onOpen={setSelectedVod} />
        : <PosterRows rows={rows} onOpen={setSelectedVod} />}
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
    });
  };

  return (
    <div
      role="dialog" aria-modal="true" aria-label="Movie details"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        onTouchStart={(e) => { e.currentTarget.dataset.y = e.currentTarget.scrollTop > 0 ? '' : String(e.touches[0].clientY); }}
        onTouchEnd={(e) => { const y = e.currentTarget.dataset.y; if (y && e.changedTouches[0].clientY - Number(y) > 110) onClose(); }}
        className="relative max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-white/10 bg-surface"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close movie details"
          className="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center text-white drop-shadow hover:text-white/70"
        >
          <X className="h-4 w-4" />
        </button>

        {item.backdrop && (
          <div className="relative h-56 w-full sm:h-72">
            <MediaArtwork src={item.backdrop} alt={item.title} kind="backdrop" className="h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/55 to-transparent" />
          </div>
        )}

        <div className={`relative px-5 pb-6 sm:px-7 ${item.backdrop ? '-mt-20' : 'pt-16'}`}>
          <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
            {item.poster && <div className="w-32 shrink-0 overflow-hidden rounded-lg sm:w-40">
              <MediaArtwork
                src={item.poster}
                alt={item.title}
                kind="poster"
                className="aspect-[2/3] w-full object-cover"
              />
            </div>}

            <div className="flex-1 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-label-2">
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

              <h2 className="text-2xl font-bold tracking-tight text-label sm:text-3xl">
                {item.title}
              </h2>

              {item.genre && <p className="text-xs text-label-2">{item.genre}</p>}

              <div data-actions className="flex flex-wrap items-center gap-3 pt-2">
                {canResume ? (
                  <>
                    <button
                      type="button"
                      onClick={() => launchPlay(true)}
                      className="inline-flex h-10 items-center gap-2 rounded-lg bg-label px-5 text-sm font-medium text-canvas hover:opacity-85"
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
                      className="inline-flex h-10 items-center gap-2 px-2 text-sm font-medium text-label hover:text-label-2"
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>Start Over</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => launchPlay(false)}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-label px-5 text-sm font-medium text-canvas hover:opacity-85"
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
                  className="inline-flex h-10 items-center gap-2 px-2 text-sm font-medium text-label hover:text-label-2"
                >
                  <Heart className={`h-4 w-4 ${fav ? 'fill-amber-400 text-amber-400' : ''}`} />
                  <span>{fav ? 'Favorited' : 'Favorite'}</span>
                </button>
              </div>
            </div>
          </div>

          {item.description && (
            <div className="mt-6 border-t border-white/[0.07] pt-4">
              <h3 className="text-xs font-semibold tracking-wide text-label-2">Synopsis</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-label/90">{item.description}</p>
            </div>
          )}

          {related.length > 0 && (
            <div className="mt-6 border-t border-white/[0.07] pt-4">
              <h3 className="mb-3 text-xs font-semibold tracking-wide text-label-2">
                Related in {item.category}
              </h3>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                {related.map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => setSelectedVod(rel)}
                    className="group block w-full min-w-0 text-left"
                  >
                    <div className="aspect-[2/3] overflow-hidden rounded-md border border-white/10 bg-canvas">
                      <MediaArtwork
                        src={rel.poster}
                        alt={rel.title}
                        kind="poster"
                        className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform"
                      />
                    </div>
                    <p className="mt-1.5 truncate text-xs font-medium text-label">{rel.title}</p>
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
