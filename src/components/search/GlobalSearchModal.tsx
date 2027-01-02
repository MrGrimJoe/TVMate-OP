import { More } from '../ui/Rows';
import { searchPortals } from '../../adapters/sourceRegistry';
import { Camera, FolderCog, Search, Tv } from 'lucide-react';
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { channelTarget, matchesChannelQuery } from '../../media/channels';
import { MediaArtwork } from '../ui/MediaArtwork';

/** First `n` items that match, without walking the whole list once there are enough. */
function take<T>(list: T[], keep: (item: T) => boolean, n: number): T[] {
  const out: T[] = [];
  for (let i = 0; i < list.length && out.length < n; i++) if (keep(list[i])) out.push(list[i]);
  return out;
}

/** On a phone the on-screen keyboard covers the bottom of a fixed sheet; follow the part that is really visible. */
function useVisibleArea(): { top: number; height: number } | null {
  const [area, setArea] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !window.matchMedia('(max-width: 639px)').matches) return;
    const apply = () => setArea({ top: vv.offsetTop, height: vv.height });
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => {
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
    };
  }, []);
  return area;
}

export const GlobalSearchModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const {
    channels,
    vod,
    series,
    cameras,
    sources,
    playMedia,
    setSelectedVod,
    setSelectedSeries,
    setSection,
    section,
  } = useApp();
  const scope = section === 'live' ? 'live' : section === 'vod' ? 'movies' : section === 'series' ? 'series' : 'all';
  const label = scope === 'live' ? 'Search channels' : scope === 'movies' ? 'Search movies' : scope === 'series' ? 'Search series' : 'Search';

  const [query, setQuery] = useState('');
  // Typing stays instant on a big library; the lists catch up a moment later.
  const deferred = useDeferredValue(query);
  const inputRef = useRef<HTMLInputElement>(null);
  const area = useVisibleArea();

  // Escape closes, and the page behind does not scroll under the sheet.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = before;
    };
  }, [onClose]);

  const episodes = useMemo(
    () => series.flatMap((s) => s.seasons.flatMap((sn) => sn.episodes.map((ep) => ({ series: s, episode: ep })))),
    [series]
  );

  // Each time the end of the list comes into view, another batch is shown.
  const [batches, setBatches] = useState(1);
  useEffect(() => setBatches(1), [deferred]);

  // Portals are asked too, once typing pauses: their libraries can be bigger than what is saved here.
  const [asking, setAsking] = useState(false);
  const known = useRef(new Set<string>());
  known.current = new Set([...vod, ...series].map((x) => x.id));
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3 || scope === 'live' || !sources.some((s) => s.type === 'stalker')) return;
    const id = window.setTimeout(() => {
      setAsking(true);
      void searchPortals(sources, q, known.current).finally(() => setAsking(false));
    }, 700);
    return () => window.clearTimeout(id);
  }, [query, scope, sources]);

  const results = useMemo(() => {
    const q = deferred.trim().toLowerCase();
    // A section's search opens on its own titles; the search over everything opens empty.
    if (!q && scope === 'all') return null;

    const matchedChannels = take(channels, (c) => matchesChannelQuery(c, q), 30 * batches);

    const matchedVod = take(vod, (v) => v.title.toLowerCase().includes(q) || (v.genre || '').toLowerCase().includes(q), 30 * batches);

    const matchedSeries = take(series, (x) => x.title.toLowerCase().includes(q) || (x.genre || '').toLowerCase().includes(q), 30 * batches);

    const matchedEpisodes = take(episodes, (row) => row.episode.title.toLowerCase().includes(q), 15 * batches);

    const matchedCameras = take(cameras, (c) => c.name.toLowerCase().includes(q) || (c.description || '').toLowerCase().includes(q), 8);

    const matchedSources = take(sources, (x) => x.name.toLowerCase().includes(q), 6);

    const inScope = <T,>(list: T[], ...scopes: string[]) => (scope === 'all' || scopes.includes(scope) ? list : []);
    return {
      matchedChannels: inScope(matchedChannels, 'live'),
      matchedVod: inScope(matchedVod, 'movies'),
      matchedSeries: inScope(matchedSeries, 'series'),
      matchedEpisodes: scope === 'series' && matchedSeries.length ? [] : inScope(matchedEpisodes, 'series'),
      matchedCameras: inScope(matchedCameras),
      matchedSources: inScope(matchedSources),
    };
  }, [deferred, channels, vod, series, cameras, sources, episodes, scope, batches]);

  const totalResults = results
    ? results.matchedChannels.length +
      results.matchedVod.length +
      results.matchedSeries.length +
      results.matchedEpisodes.length +
      results.matchedCameras.length +
      results.matchedSources.length
    : 0;

  const searching = query !== deferred;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Search"
      style={area ? { top: area.top, height: area.height } : undefined}
      className="page-in fixed inset-x-0 top-0 z-50 flex h-dvh flex-col items-center bg-canvas"
      onClick={onClose}
    >
      <div
        className="flex min-h-0 w-full max-w-6xl flex-1 flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-white/[0.08] px-3 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:px-4 sm:py-3">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-label-3" />
            <input
              ref={inputRef}
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={label}
              aria-label="Search your library"
              autoFocus
              className="h-11 w-full rounded-lg bg-surface pl-9 pr-3 text-sm text-label placeholder:text-label-3 focus:outline-none "
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 shrink-0 items-center justify-center px-2 text-sm font-medium text-accent-text"
          >
            Cancel
          </button>
        </div>

        <div
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-3 "
          onTouchMove={() => inputRef.current?.blur()}
          aria-busy={searching}
        >
          {!results ? (
            <p className="py-8 text-center text-xs text-label-3">
              Find anything in your library.
            </p>
          ) : searching ? (
            <p className="py-8 text-center text-xs text-label-3">Searching…</p>
          ) : totalResults === 0 ? (
            <p className="py-8 text-center text-xs text-label-2">
              {asking ? 'Asking your provider…' : <>No matches found for &ldquo;{deferred}&rdquo;.</>}
            </p>
          ) : (
            results && (
              <>
                {results.matchedChannels.length > 0 && (
                  <div className="space-y-1">
                    <p className="px-2 text-[11px] font-semibold text-label-3">Live Channels</p>
                    {results.matchedChannels.map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          playMedia(channelTarget(ch));
                        }}
                        className="flex w-full items-center gap-3 min-h-[48px] rounded-lg px-2.5 py-2 text-left hover:bg-white/5"
                      >
                        <Tv className="h-4 w-4 shrink-0 text-accent-text" />
                        <span className="truncate text-sm text-label">{ch.name}</span>
                        <span className="ml-auto text-xs text-label-3">{ch.group}</span>
                      </button>
                    ))}
                  </div>
                )}

                {results.matchedVod.length > 0 && (
                  <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-6">
                    {results.matchedVod.map((item) => (
                      <button key={item.id} type="button" onClick={() => { onClose(); setSelectedVod(item); }} className="min-w-0 text-left">
                        <div className="aspect-[2/3] overflow-hidden rounded-md bg-surface">
                          <MediaArtwork src={item.poster} alt={item.title} kind="poster" className="h-full w-full object-cover" />
                        </div>
                        <p className="mt-1 truncate text-xs text-label-2">{item.title}</p>
                      </button>
                    ))}
                  </div>
                )}

                {results.matchedSeries.length > 0 && (
                  <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-6">
                    {results.matchedSeries.map((item) => (
                      <button key={item.id} type="button" onClick={() => { onClose(); setSelectedSeries(item); }} className="min-w-0 text-left">
                        <div className="aspect-[2/3] overflow-hidden rounded-md bg-surface">
                          <MediaArtwork src={item.poster} alt={item.title} kind="poster" className="h-full w-full object-cover" />
                        </div>
                        <p className="mt-1 truncate text-xs text-label-2">{item.title}</p>
                      </button>
                    ))}
                  </div>
                )}

                {results.matchedEpisodes.length > 0 && (
                  <div className="space-y-1">
                    <p className="px-2 text-[11px] font-semibold text-label-3">Episodes</p>
                    {results.matchedEpisodes.map(({ series: s, episode: ep }) => (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          playMedia({
                            id: ep.id,
                            kind: 'episode',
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
                        }}
                        className="flex w-full items-center justify-between gap-3 min-h-[48px] rounded-lg px-2.5 py-2 text-left hover:bg-white/5"
                      >
                        <span className="truncate text-sm text-label">{ep.title}</span>
                        <span className="shrink-0 text-xs text-label-3">
                          {s.title} S{ep.seasonNumber}E{ep.episodeNumber}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {results.matchedCameras.length > 0 && (
                  <div className="space-y-1">
                    <p className="px-2 text-[11px] font-semibold text-label-3">Cameras</p>
                    {results.matchedCameras.map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          setSection('cameras');
                        }}
                        className="flex w-full items-center gap-3 min-h-[48px] rounded-lg px-2.5 py-2 text-left hover:bg-white/5"
                      >
                        <Camera className="h-4 w-4 shrink-0 text-accent-text" />
                        <span className="truncate text-sm text-label">{cam.name}</span>
                      </button>
                    ))}
                  </div>
                )}

                {(results.matchedChannels.length >= 30 * batches || results.matchedVod.length >= 30 * batches ||
                  results.matchedSeries.length >= 30 * batches || results.matchedEpisodes.length >= 15 * batches) && (
                  <More onSee={() => setBatches((n) => n + 1)} />
                )}
                {asking && <p className="text-center text-xs text-label-3">Asking your provider…</p>}

                {results.matchedSources.length > 0 && (
                  <div className="space-y-1">
                    <p className="px-2 text-[11px] font-semibold text-label-3">Connections</p>
                    {results.matchedSources.map((src) => (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          setSection('sources');
                        }}
                        className="flex w-full items-center gap-3 min-h-[48px] rounded-lg px-2.5 py-2 text-left hover:bg-white/5"
                      >
                        <FolderCog className="h-4 w-4 shrink-0 text-label-2" />
                        <span className="truncate text-sm text-label">{src.name}</span>
                        <span className="ml-auto text-xs uppercase text-label-3">{src.type}</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )
          )}
        </div>
      </div>
    </div>
  );
};
