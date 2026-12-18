import { Heart, History, Play, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { MediaArtwork } from '../ui/MediaArtwork';

export const FavoritesView: React.FC = () => {
  const {
    favorites,
    history,
    channels,
    vod,
    series,
    playMedia,
    setSelectedVod,
    setSelectedSeries,
    setSection,
    toggleFavorite,
    clearWatchHistory,
  } = useApp();

  const [tab, setTab] = useState<'favorites' | 'history'>('favorites');

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#f3f5f8]">
            Favorites &amp; History
          </h1>
          <p className="mt-0.5 text-xs text-[#9aa3b2]">
            Cross-source saved channels, movies, series, cameras, and watch resume positions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-white/10 bg-[#12151b] p-0.5">
            <button
              type="button"
              onClick={() => setTab('favorites')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                tab === 'favorites' ? 'bg-[#3b82f6] text-white' : 'text-[#9aa3b2] hover:text-white'
              }`}
            >
              <Heart className="h-3.5 w-3.5" />
              <span>Favorites ({favorites.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                tab === 'history' ? 'bg-[#3b82f6] text-white' : 'text-[#9aa3b2] hover:text-white'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>History ({history.length})</span>
            </button>
          </div>

          {tab === 'history' && history.length > 0 && (
            <button
              type="button"
              onClick={() => void clearWatchHistory()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#12151b] px-3 py-1.5 text-xs text-[#9aa3b2] hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {tab === 'favorites' ? (
        favorites.length === 0 ? (
          <div className="rounded-xl border border-white/[0.07] bg-[#12151b] p-12 text-center">
            <Heart className="mx-auto h-8 w-8 text-[#657083]" />
            <p className="mt-3 text-sm font-medium text-[#f3f5f8]">No favorites saved yet</p>
            <p className="mt-1 text-xs text-[#9aa3b2]">
              Favorite channels, movies, series, or cameras to access them from any source view.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {favorites.map((fav) => (
              <div
                key={fav.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#12151b] p-3"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (fav.kind === 'channel') {
                      const ch = channels.find((c) => c.id === fav.itemId);
                      if (ch) {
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
                      }
                    } else if (fav.kind === 'vod') {
                      const v = vod.find((x) => x.id === fav.itemId);
                      if (v) setSelectedVod(v);
                    } else if (fav.kind === 'series') {
                      const s = series.find((x) => x.id === fav.itemId);
                      if (s) setSelectedSeries(s);
                    } else if (fav.kind === 'camera') {
                      setSection('cameras');
                    }
                  }}
                  className="flex flex-1 items-center gap-3 min-w-0 text-left"
                >
                  <MediaArtwork
                    src={fav.image}
                    alt={fav.title}
                    kind="logo"
                    className="h-12 w-12 shrink-0 rounded-md object-cover bg-[#0b0d10]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[#f3f5f8]">{fav.title}</p>
                    <p className="truncate text-xs capitalize text-[#9aa3b2]">
                      {fav.kind}
                      {fav.subtitle ? ` · ${fav.subtitle}` : ''}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void toggleFavorite({
                      itemId: fav.itemId,
                      kind: fav.kind,
                      sourceId: fav.sourceId,
                      title: fav.title,
                      subtitle: fav.subtitle,
                      image: fav.image,
                    })
                  }
                  aria-label="Remove favorite"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-amber-400 hover:bg-white/5"
                >
                  <Heart className="h-4 w-4 fill-current" />
                </button>
              </div>
            ))}
          </div>
        )
      ) : history.length === 0 ? (
        <div className="rounded-xl border border-white/[0.07] bg-[#12151b] p-12 text-center">
          <History className="mx-auto h-8 w-8 text-[#657083]" />
          <p className="mt-3 text-sm font-medium text-[#f3f5f8]">Watch history is empty</p>
        </div>
      ) : (
        <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-[#12151b]">
          {history.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => {
                if (!entry.streamUrl) return;
                playMedia({
                  id: entry.itemId,
                  kind: entry.kind,
                  sourceId: entry.sourceId,
                  title: entry.title,
                  subtitle: entry.subtitle,
                  streamUrl: entry.streamUrl,
                  formatHint: entry.formatHint,
                  poster: entry.image,
                  isLive: entry.kind === 'channel',
                  resumePositionSeconds: entry.kind !== 'channel' ? entry.positionSeconds : undefined,
                  seriesId: entry.seriesId,
                  seasonNumber: entry.seasonNumber,
                  episodeNumber: entry.episodeNumber,
                });
              }}
              className="flex w-full items-center justify-between gap-4 p-3.5 text-left transition-colors hover:bg-white/[0.03]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <MediaArtwork
                  src={entry.image}
                  alt={entry.title}
                  kind="logo"
                  className="h-11 w-11 shrink-0 rounded-md object-cover bg-[#0b0d10]"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#f3f5f8]">{entry.title}</p>
                  <p className="truncate text-xs text-[#9aa3b2] tabular-nums">
                    {entry.kind.toUpperCase()} · {new Date(entry.updatedAt).toLocaleString()}
                  </p>
                </div>
              </div>
              <Play className="h-4 w-4 shrink-0 text-[#3b82f6]" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
