import { fetchRetry } from '../net/retry';
import { describeReply, parsePortalJson } from '../net/portalJson';
import { archiveDays } from '../catchup/catchup';
import { assertNotMixedContent, explainFetchError, httpStatusProblem, NetworkProblem } from '../net/diagnose';
import { redactUrl, sanitizeText, sanitizeUrl } from '../security/cryptoVault';
import type {
  Channel,
  EpgProgram,
  MediaFormat,
  Season,
  SeriesItem,
  VodItem,
} from '../types/media';

export interface XtreamConfig {
  portalUrl: string;
  username: string;
  password: string;
  preferHls?: boolean;
}

/**
 * Stream URLs are stored with these placeholders instead of the real username/password, so provider
 * credentials never end up in the catalog, history or exports. They are filled in at play time.
 */
export const XT_USER_TOKEN = '{{xt_user}}';
export const XT_PASS_TOKEN = '{{xt_pass}}';

export function hasXtreamCredentialTokens(url: string): boolean {
  return url.includes(XT_USER_TOKEN) || url.includes(XT_PASS_TOKEN);
}

export function fillXtreamCredentials(url: string, username: string, password: string): string {
  return url
    .split(XT_USER_TOKEN)
    .join(encodeURIComponent(username))
    .split(XT_PASS_TOKEN)
    .join(encodeURIComponent(password));
}

export interface XtreamSyncResult {
  warnings: string[];
  channels: Channel[];
  vod: VodItem[];
  series: SeriesItem[];
  epg: EpgProgram[];
  serverInfo: {
    status: string;
    expDate?: string;
    activeCons?: string;
    maxConnections?: string;
  };
}

interface RawCategory {
  category_id: string | number;
  category_name: string;
}

interface RawLiveStream {
  num?: number;
  name: string;
  stream_id: number;
  stream_icon?: string;
  epg_channel_id?: string;
  category_id?: string | number;
  tv_archive?: number;
  tv_archive_duration?: number;
}

interface RawVodStream {
  stream_id: number;
  name: string;
  stream_icon?: string;
  rating?: string | number;
  added?: string;
  category_id?: string | number;
  container_extension?: string;
}

interface RawSeries {
  series_id: number;
  name: string;
  cover?: string;
  plot?: string;
  releaseDate?: string;
  genre?: string;
  rating?: string | number;
  category_id?: string | number;
}

function normalizeBaseUrl(raw: string): string {
  const checked = sanitizeUrl(raw);
  if (!checked.valid) {
    throw new Error(checked.error || 'Invalid Xtream portal URL.');
  }
  const u = new URL(checked.url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Xtream portal URL must use http:// or https://.');
  }
  return u.origin + u.pathname.replace(/\/(player_api|get|xmltv|panel_api)\.php.*$/i, '').replace(/\/c\/?$/i, '').replace(/\/+$/, '');
}

async function fetchJsonWithDiagnostics<T>(url: string, label: string, timeoutMs = 45_000): Promise<T> {
  assertNotMixedContent(url, label);
  let res: Response;
  try {
    res = await fetchRetry(url, timeoutMs);
  } catch (err) {
    throw explainFetchError(err, url, label);
  }
  if (!res.ok) throw httpStatusProblem(label, res.status);
  const text = await res.text();
  try {
    return parsePortalJson(text) as T;
  } catch {
    throw new NetworkProblem('not_json', `${label} returned ${describeReply(text)} instead of data, from ${redactUrl(url)}.`);
  }
}

function mapExtToFormat(ext?: string): MediaFormat {
  const e = (ext || '').toLowerCase();
  if (e === 'm3u8') return 'hls';
  if (e === 'mp4' || e === 'm4v') return 'mp4';
  if (e === 'webm') return 'webm';
  return 'unknown';
}

export async function testXtreamConnection(config: XtreamConfig): Promise<{
  ok: boolean;
  message: string;
  serverInfo?: XtreamSyncResult['serverInfo'];
}> {
  const base = normalizeBaseUrl(config.portalUrl);
  const authUrl = `${base}/player_api.php?username=${encodeURIComponent(
    config.username
  )}&password=${encodeURIComponent(config.password)}`;

  const data = await fetchJsonWithDiagnostics<{
    user_info?: {
      auth?: number;
      status?: string;
      exp_date?: string;
      active_cons?: string;
      max_connections?: string;
    };
  }>(authUrl, 'Xtream authentication');

  if (!data?.user_info || data.user_info.auth !== 1) {
    return {
      ok: false,
      message: 'Authentication rejected by Xtream portal. Verify username and password.',
    };
  }

  return {
    ok: true,
    message: `Connected (${sanitizeText(data.user_info.status || 'Active', 40)})`,
    serverInfo: {
      status: sanitizeText(data.user_info.status || 'Active', 40),
      expDate: data.user_info.exp_date,
      activeCons: data.user_info.active_cons,
      maxConnections: data.user_info.max_connections,
    },
  };
}

export async function syncXtreamSource(
  sourceId: string,
  config: XtreamConfig
): Promise<XtreamSyncResult> {
  const base = normalizeBaseUrl(config.portalUrl);
  const creds = `username=${encodeURIComponent(config.username)}&password=${encodeURIComponent(
    config.password
  )}`;

  const authCheck = await testXtreamConnection(config);
  if (!authCheck.ok || !authCheck.serverInfo) {
    throw new Error(authCheck.message);
  }

  const warnings: string[] = [];
  const load = <T>(action: string, label: string) =>
    fetchJsonWithDiagnostics<T>(`${base}/player_api.php?${creds}&action=${action}`, label, 120_000).then((data) => {
      if (!Array.isArray(data)) throw new Error(`${label} was not a list.`);
      return data;
    });
  // Panels often limit simultaneous requests, so whatever fails is asked for again on its own.
  const requests = [
    ['get_live_categories', 'Live categories'],
    ['get_live_streams', 'Live streams'],
    ['get_vod_categories', 'VOD categories'],
    ['get_vod_streams', 'VOD streams'],
    ['get_series_categories', 'Series categories'],
    ['get_series', 'Series catalog'],
  ] as const;
  const first = await Promise.allSettled(requests.map(([action, label]) => load<unknown>(action, label)));
  const lists: unknown[][] = [];
  for (const [i, result] of first.entries()) {
    const [action, label] = requests[i];
    if (result.status === 'fulfilled') {
      lists.push(result.value as unknown[]);
      continue;
    }
    try {
      lists.push((await load<unknown>(action, label)) as unknown[]);
    } catch (err) {
      lists.push([]);
      warnings.push(`${label} did not load: ${err instanceof Error ? err.message : 'unknown error'}`);
    }
  }
  const [liveCats, liveStreams, vodCats, vodStreams, seriesCats, seriesList] = lists as [
    RawCategory[], RawLiveStream[], RawCategory[], RawVodStream[], RawCategory[], RawSeries[],
  ];

  const liveCatMap = new Map(
    (Array.isArray(liveCats) ? liveCats : []).map((c) => [
      String(c.category_id),
      sanitizeText(c.category_name, 80) || 'General',
    ])
  );
  const vodCatMap = new Map(
    (Array.isArray(vodCats) ? vodCats : []).map((c) => [
      String(c.category_id),
      sanitizeText(c.category_name, 80) || 'Movies',
    ])
  );
  const seriesCatMap = new Map(
    (Array.isArray(seriesCats) ? seriesCats : []).map((c) => [
      String(c.category_id),
      sanitizeText(c.category_name, 80) || 'Series',
    ])
  );

  // Some accounts are not allowed HLS, and their .m3u8 addresses never play.
  const account = await fetchJsonWithDiagnostics<{ user_info?: { allowed_output_formats?: unknown } }>(
    `${base}/player_api.php?${creds}`,
    'Account info'
  ).catch(() => null);
  const allowed = account?.user_info?.allowed_output_formats;
  const hlsRefused = Array.isArray(allowed) && allowed.includes('ts') && !allowed.includes('m3u8');
  const liveExt = config.preferHls !== false && !hlsRefused ? 'm3u8' : 'ts';

  const channels: Channel[] = (Array.isArray(liveStreams) ? liveStreams : []).map(
    (item, idx) => {
      const iconCheck = item.stream_icon ? sanitizeUrl(item.stream_icon) : null;
      const supportsCatchup = item.tv_archive === 1;
      const catchupDays = supportsCatchup ? archiveDays(Number(item.tv_archive_duration)) ?? 1 : undefined;

      return {
        id: `${sourceId}_xt_live_${item.stream_id}`,
        sourceId,
        number: item.num || idx + 1,
        order: idx + 1,
        numberFromSource: false,
        name: sanitizeText(item.name, 160) || `Channel ${idx + 1}`,
        streamUrl: `${base}/live/${XT_USER_TOKEN}/${XT_PASS_TOKEN}/${item.stream_id}.${liveExt}`,
        formatHint: liveExt === 'm3u8' ? 'hls' : 'unknown',
        logo: iconCheck?.valid ? iconCheck.url : undefined,
        group: liveCatMap.get(String(item.category_id)) || 'General',
        adult: String((item as { is_adult?: unknown }).is_adult) === '1' || undefined,
        epgId: sanitizeText(item.epg_channel_id || '', 120) || undefined,
        supportsCatchup,
        catchupDays,
        catchupTemplate: supportsCatchup
          ? `${base}/timeshift/${XT_USER_TOKEN}/${XT_PASS_TOKEN}/{duration}/{start}/${item.stream_id}.ts`
          : undefined,
      };
    }
  );

  const vod: VodItem[] = (Array.isArray(vodStreams) ? vodStreams : []).map((item) => {
    const ext = item.container_extension || 'mp4';
    const posterCheck = item.stream_icon ? sanitizeUrl(item.stream_icon) : null;
    return {
      id: `${sourceId}_xt_vod_${item.stream_id}`,
      sourceId,
      title: sanitizeText(item.name, 180) || 'Untitled Movie',
      streamUrl: `${base}/movie/${XT_USER_TOKEN}/${XT_PASS_TOKEN}/${item.stream_id}.${ext}`,
      formatHint: mapExtToFormat(ext),
      poster: posterCheck?.valid ? posterCheck.url : undefined,
      category: vodCatMap.get(String(item.category_id)) || 'Movies',
      rating: item.rating ? sanitizeText(String(item.rating), 16) : undefined,
      adult: String((item as { is_adult?: unknown }).is_adult) === '1' || undefined,
      addedAt: item.added ? Number(item.added) * 1000 : Date.now(),
    };
  });

  const series: SeriesItem[] = (Array.isArray(seriesList) ? seriesList : []).map(
    (item) => {
      const posterCheck = item.cover ? sanitizeUrl(item.cover) : null;
      return {
        id: `${sourceId}_xt_series_${item.series_id}`,
        sourceId,
        title: sanitizeText(item.name, 180) || 'Untitled Series',
        poster: posterCheck?.valid ? posterCheck.url : undefined,
        description: sanitizeText(item.plot || '', 600) || undefined,
        year: sanitizeText(item.releaseDate || '', 20) || undefined,
        genre: sanitizeText(item.genre || '', 80) || undefined,
        category: seriesCatMap.get(String(item.category_id)) || 'Series',
        rating: item.rating ? sanitizeText(String(item.rating), 16) : undefined,
        seasons: [],
      };
    }
  );

  return {
    channels,
    vod,
    series,
    warnings,
    epg: [],
    serverInfo: authCheck.serverInfo,
  };
}

/** Downloads the provider's XMLTV guide (xmltv.php). Credentials go in the request only, never into stored data. */
export async function fetchXtreamXmltv(config: XtreamConfig): Promise<string> {
  const base = normalizeBaseUrl(config.portalUrl);
  const url = `${base}/xmltv.php?username=${encodeURIComponent(config.username)}&password=${encodeURIComponent(
    config.password
  )}`;
  assertNotMixedContent(url, 'The provider guide');
  let res: Response;
  try {
    res = await fetchRetry(url, 90_000);
  } catch (err) {
    throw explainFetchError(err, url, 'The provider guide');
  }
  if (!res.ok) throw httpStatusProblem('The provider guide', res.status);
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > 80 * 1024 * 1024) {
    throw new Error('The provider guide is larger than 80 MB, which is too big to process in the browser.');
  }
  return res.text();
}

export async function fetchXtreamSeriesSeasons(
  sourceId: string,
  seriesNumericId: string,
  config: XtreamConfig
): Promise<Season[]> {
  const base = normalizeBaseUrl(config.portalUrl);
  const url = `${base}/player_api.php?username=${encodeURIComponent(
    config.username
  )}&password=${encodeURIComponent(config.password)}&action=get_series_info&series_id=${encodeURIComponent(
    seriesNumericId
  )}`;

  const payload = await fetchJsonWithDiagnostics<{
    episodes?: Record<
      string,
      Array<{
        id: string;
        episode_num: number;
        title: string;
        container_extension?: string;
        info?: { plot?: string; movie_image?: string; duration_secs?: number };
      }>
    >;
  }>(url, 'Series seasons');

  const episodesBySeason = payload?.episodes || {};
  const seasons: Season[] = [];

  for (const [seasonKey, eps] of Object.entries(episodesBySeason)) {
    const seasonNumber = Number.parseInt(seasonKey, 10) || 1;
    seasons.push({
      seasonNumber,
      title: `Season ${seasonNumber}`,
      episodes: (Array.isArray(eps) ? eps : []).map((ep) => {
        const ext = ep.container_extension || 'mp4';
        const thumbCheck = ep.info?.movie_image ? sanitizeUrl(ep.info.movie_image) : null;
        return {
          id: `${sourceId}_xt_ep_${ep.id}`,
          episodeNumber: Number(ep.episode_num) || 1,
          seasonNumber,
          title: sanitizeText(ep.title, 180) || `Episode ${ep.episode_num}`,
          description: sanitizeText(ep.info?.plot || '', 500) || undefined,
          thumbnail: thumbCheck?.valid ? thumbCheck.url : undefined,
          streamUrl: `${base}/series/${XT_USER_TOKEN}/${XT_PASS_TOKEN}/${ep.id}.${ext}`,
          formatHint: mapExtToFormat(ext),
          runtimeMinutes: ep.info?.duration_secs
            ? Math.round(ep.info.duration_secs / 60)
            : undefined,
        };
      }),
    });
  }

  seasons.sort((a, b) => a.seasonNumber - b.seasonNumber);
  return seasons;
}
