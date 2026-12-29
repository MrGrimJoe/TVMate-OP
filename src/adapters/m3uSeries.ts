import type { SeriesItem, VodItem } from '../types/media';

// "Show Name S01 E02", "Show Name - s1e2 - Pilot"
const EPISODE_RE = /^(.+?)[\s._-]+S(\d{1,2})[\s._-]*E(\d{1,3})(?!\d)/i;

/** Playlists list episodes as loose files; fold the ones named SxxEyy into shows. */
export function splitSeries(entries: VodItem[], sourceId: string): { movies: VodItem[]; series: SeriesItem[] } {
  const movies: VodItem[] = [];
  const shows = new Map<string, SeriesItem>();
  for (const v of entries) {
    const m = EPISODE_RE.exec(v.title);
    if (!m) {
      movies.push(v);
      continue;
    }
    const title = m[1].replace(/[\s._-]+$/, '');
    const key = title.toLowerCase();
    let show = shows.get(key);
    if (!show) {
      // Keyed by name, so favourites survive a refresh that reorders the playlist.
      show = { id: `${sourceId}_series_${encodeURIComponent(key)}`, sourceId, title, poster: v.poster, category: v.category, seasons: [] };
      shows.set(key, show);
    }
    const seasonNumber = Number(m[2]);
    let season = show.seasons.find((s) => s.seasonNumber === seasonNumber);
    if (!season) {
      season = { seasonNumber, title: `Season ${seasonNumber}`, episodes: [] };
      show.seasons.push(season);
    }
    season.episodes.push({
      id: `${show.id}_s${seasonNumber}e${Number(m[3])}_${season.episodes.length}`,
      seasonNumber,
      episodeNumber: Number(m[3]),
      title: v.title,
      streamUrl: v.streamUrl,
      formatHint: v.formatHint,
      thumbnail: v.poster,
      drm: v.drm,
    });
  }
  const series = [...shows.values()];
  for (const show of series) {
    show.seasons.sort((a, b) => a.seasonNumber - b.seasonNumber);
    for (const s of show.seasons) s.episodes.sort((a, b) => a.episodeNumber - b.episodeNumber);
  }
  return { movies, series };
}
