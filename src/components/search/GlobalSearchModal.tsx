import { Camera, Film, FolderCog, Layers, Search, Tv, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { MediaArtwork } from '../ui/MediaArtwork';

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
  } = useApp();

  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;

    const matchedChannels = channels
      .filter((c) => c.name.toLowerCase().includes(q) || c.group.toLowerCase().includes(q))
      .slice(0, 8);

    const matchedVod = vod
      .filter((v) => v.title.toLowerCase().includes(q) || (v.genre || '').toLowerCase().includes(q))
      .slice(0, 8);

    const matchedSeries = series
      .filter((s) => s.title.toLowerCase().includes(q) || (s.genre || '').toLowerCase().includes(q))
      .slice(0, 6);

    const matchedEpisodes = series
      .flatMap((s) =>
        s.seasons.flatMap((sn) =>
          sn.episodes.map((ep) => ({ series: s, episode: ep }))
        )
      )
      .filter((row) => row.episode.title.toLowerCase().includes(q))
      .slice(0, 6);

    const matchedCameras = cameras
      .filter((c) => c.name.toLowerCase().includes(q) || (c.description || '').toLowerCase().includes(q))
      .slice(0, 5);

    const matchedSources = sources
      .filter((s) => s.name.toLowerCase().includes(q))
      .slice(0, 4);

    return {
      matchedChannels,
      matchedVod,
      matchedSeries,
      matchedEpisodes,
      matchedCameras,
      matchedSources,
    };
  }, [query, channels, vod, series, cameras, sources]);

  const totalResults = results
    ? results.matchedChannels.length +
      results.matchedVod.length +
      results.matchedSeries.length +
      results.matchedEpisodes.length +
      results.matchedCameras.length +
      results.matchedSources.length
    : 0;

  return (
    <div
      role="dialog" aria-modal="true" aria-label="Search"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/80 p-4 pt-16 sm:pt-20"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-white/15 bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-label-2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search live channels, movies, series, episodes, cameras, sources..."
            autoFocus
            className="flex-1 bg-transparent text-sm text-label placeholder:text-label-3 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-label-2 hover:bg-white/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-3 space-y-4">
          {!query.trim() ? (
            <p className="py-8 text-center text-xs text-label-3">
              Type to search across your entire TVmate OP library.
            </p>
          ) : totalResults === 0 ? (
            <p className="py-8 text-center text-xs text-label-2">
              No matches found for &ldquo;{query}&rdquo;.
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
                          playMedia({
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
                        }}
                        className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/5"
                      >
                        <Tv className="h-4 w-4 shrink-0 text-accent-text" />
                        <span className="truncate text-sm text-label">{ch.name}</span>
                        <span className="ml-auto text-xs text-label-3">{ch.group}</span>
                      </button>
                    ))}
                  </div>
                )}

                {results.matchedVod.length > 0 && (
                  <div className="space-y-1">
                    <p className="px-2 text-[11px] font-semibold text-label-3">Movies</p>
                    {results.matchedVod.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          setSelectedVod(item);
                        }}
                        className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/5"
                      >
                        <MediaArtwork
                          src={item.poster}
                          alt={item.title}
                          kind="logo"
                          className="h-8 w-8 shrink-0 rounded object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-label">{item.title}</p>
                          <p className="truncate text-xs text-label-3">{item.category}</p>
                        </div>
                        <Film className="h-4 w-4 shrink-0 text-label-3" />
                      </button>
                    ))}
                  </div>
                )}

                {results.matchedSeries.length > 0 && (
                  <div className="space-y-1">
                    <p className="px-2 text-[11px] font-semibold text-label-3">Series</p>
                    {results.matchedSeries.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          setSelectedSeries(s);
                        }}
                        className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/5"
                      >
                        <Layers className="h-4 w-4 shrink-0 text-accent-text" />
                        <span className="truncate text-sm text-label">{s.title}</span>
                        <span className="ml-auto text-xs text-label-3">{s.category}</span>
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
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/5"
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
                        className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/5"
                      >
                        <Camera className="h-4 w-4 shrink-0 text-accent-text" />
                        <span className="truncate text-sm text-label">{cam.name}</span>
                      </button>
                    ))}
                  </div>
                )}

                {results.matchedSources.length > 0 && (
                  <div className="space-y-1">
                    <p className="px-2 text-[11px] font-semibold text-label-3">Sources</p>
                    {results.matchedSources.map((src) => (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          setSection('sources');
                        }}
                        className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/5"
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
