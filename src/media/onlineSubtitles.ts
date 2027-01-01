/**
 * Subtitles from OpenSubtitles.com for films and episodes that carry none.
 * The key is built in (one per app); each IP address gets a few free downloads a day.
 */
import { hasNativeFetch, sendToNativePlayer } from '../platform/host';
import { decodeSubtitle, parseSubtitleContent, toSrt } from '../player/subtitleParser';
import type { PlaybackTarget } from '../types/media';

const API = 'https://api.opensubtitles.com/api/v1';
const LANGUAGES = 'ar,en,hi,ur';
export const SUBTITLE_KEY_STORE = 'tvmate.opensubtitlesKey';
/** A key typed in Settings wins over the one built into the app. */
const key = (): string => {
  let own = '';
  try { own = localStorage.getItem(SUBTITLE_KEY_STORE) ?? ''; } catch { /* storage is optional */ }
  return (own || (import.meta.env.VITE_OPENSUBTITLES_KEY ?? '')).trim();
};
const LANGUAGE_NAMES: Record<string, string> = { ar: 'Arabic', en: 'English', hi: 'Hindi', ur: 'Urdu' };
const PER_LANGUAGE = 3;

export interface OnlineSubtitle { id: number; label: string; name: string }

export const canFindSubtitles = (t: PlaybackTarget | null | undefined): boolean =>
  Boolean(key()) && (t?.kind === 'vod' || t?.kind === 'episode');

/** Turns a playlist title such as "EN| Heat (1995) 4K" into what a subtitle catalogue knows. */
export function searchTerms(t: Pick<PlaybackTarget, 'title' | 'subtitle' | 'seasonNumber' | 'episodeNumber' | 'kind'>) {
  let name = t.kind === 'episode' ? t.title.split(' — ')[0] : t.title;
  const year = name.match(/\b(19|20)\d\d\b/g)?.pop() ?? (t.subtitle ?? '').match(/^(19|20)\d\d\b/)?.[0];
  name = name
    .replace(/^\s*\|?[A-Z]{2,3}\s*(\||:| - )\s*/, '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\b(4K|UHD|FHD|HD|SD|2160p|1080p|720p|480p|HEVC|H\.?26[45]|x26[45]|WEB-?DL|BluRay|MULTI)\b/gi, ' ')
    .replace(/\.(mkv|mp4|avi)$/i, '')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // A year at the end is a release date; "1917" on its own is the title.
  if (year && name.endsWith(year) && name !== year) name = name.slice(0, -year.length).replace(/[\s-]+$/, '');
  return { query: name, year: name === year ? undefined : year, season: t.seasonNumber, episode: t.episodeNumber };
}

const headers = (): Record<string, string> => {
  const agent = `TVMate v${__APP_VERSION__}`;
  return {
    'Api-Key': key(),
    Accept: 'application/json',
    'X-User-Agent': agent,
    // A browser will not let a page set this; the Android app can.
    ...(hasNativeFetch() ? { 'User-Agent': agent } : {}),
  };
};

type SearchBody = { data?: Array<{ attributes?: { language?: string; release?: string; files?: Array<{ file_id?: number; file_name?: string }> } }> };

async function search(params: Record<string, string>): Promise<NonNullable<SearchBody['data']>> {
  // The service redirects unless parameters arrive in alphabetical order.
  const query = new URLSearchParams(Object.entries(params).sort(([a], [b]) => a.localeCompare(b)));
  const res = await fetch(`${API}/subtitles?${query}`, { headers: headers() });
  if (res.status === 401 || res.status === 403) throw new Error('The subtitle key was refused. Check it in Settings, Playback.');
  if (!res.ok) throw new Error(res.status === 429 ? 'Too many searches. Try again in a moment.' : 'Subtitle search failed.');
  return ((await res.json()) as SearchBody).data ?? [];
}

export async function findSubtitles(target: PlaybackTarget): Promise<OnlineSubtitle[]> {
  const { query, year, season, episode } = searchTerms(target);
  const params: Record<string, string> = { languages: LANGUAGES, query: query.toLowerCase() };
  if (target.kind === 'episode') {
    if (season !== undefined) params.season_number = String(season);
    if (episode !== undefined) params.episode_number = String(episode);
  } else if (year) params.year = year;
  let rows = await search(params);
  // Providers often list the wrong year.
  if (!rows.length && params.year) {
    delete params.year;
    rows = await search(params);
  }
  // A short list by language, the way a streaming app shows it, not a wall of release names.
  const counts = new Map<string, number>();
  return rows.flatMap(({ attributes: a }) => {
    const file = a?.files?.[0];
    if (!file?.file_id) return [];
    const code = (a?.language ?? '?').toLowerCase();
    const n = (counts.get(code) ?? 0) + 1;
    if (n > PER_LANGUAGE) return [];
    counts.set(code, n);
    const language = LANGUAGE_NAMES[code] ?? code.toUpperCase();
    return [{ id: file.file_id, name: language, label: n === 1 ? language : `${language} ${n}` }];
  });
}

export async function downloadSubtitle(fileId: number): Promise<{ text: string; remaining?: number }> {
  const res = await fetch(`${API}/download`, {
    method: 'POST',
    headers: { ...headers(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ file_id: fileId, sub_format: 'srt' }),
  });
  if (res.status === 406) throw new Error('No subtitle downloads left today.');
  const body = res.ok ? ((await res.json()) as { link?: string; remaining?: number }) : undefined;
  const file = body?.link ? await fetch(body.link) : undefined;
  if (!file?.ok) throw new Error('That subtitle could not be downloaded.');
  const cues = parseSubtitleContent(decodeSubtitle(new Uint8Array(await file.arrayBuffer())));
  if (!cues.length) throw new Error('That file holds no subtitles. Pick another one.');
  return { text: toSrt(cues), remaining: body!.remaining };
}

/** The Android player asks for a search (no id) or for one of its results. */
export async function answerNativePlayer(target: PlaybackTarget, fileId?: number): Promise<void> {
  try {
    if (fileId === undefined) sendToNativePlayer('subResults', { items: await findSubtitles(target) });
    else sendToNativePlayer('subText', await downloadSubtitle(fileId));
  } catch (err) {
    sendToNativePlayer('playerError', { text: err instanceof Error ? err.message : 'Subtitles are unavailable.' });
  }
}
