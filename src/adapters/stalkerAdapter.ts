import { fetchRetry } from '../net/retry';
import { assertNotMixedContent, explainFetchError, httpStatusProblem, NetworkProblem } from '../net/diagnose';
import { describeReply, parsePortalJson } from '../net/portalJson';
import { hasNativeFetch } from '../platform/host';
import { sanitizeText, sanitizeUrl } from '../security/cryptoVault';
import type { Channel, Season, VodItem, SeriesItem } from '../types/media';

/**
 * Stalker / Ministra middleware client.
 *
 * Flow: handshake -> get_profile -> get_genres -> get_all_channels, then create_link for each play.
 * Many portals hand out a placeholder command (`ffrt http://localhost/ch/123`) that is only a handle:
 * the real, short-lived stream address comes from create_link, so it is requested at play time and
 * never stored.
 *
 * Browser limit: portals identify the device with a `Cookie: mac=...` header. Browsers do not let a
 * page set the Cookie header, so a portal that insists on it only works through a gateway that adds
 * it (see docs/STALKER.md). The address you enter here is then the gateway's.
 */

export interface StalkerConfig {
  portalUrl: string;
  macAddress: string;
  token?: string;
  /** Optional login, for portals whose profile asks for one. */
  username?: string;
  password?: string;
  /** Identity the provider registered for this box. */
  deviceId?: string;
  serialNumber?: string;
  /** Sources synced before this option existed already sent IDs made from the MAC, so they keep doing so. */
  generatedIds?: boolean;
}

export interface StalkerSyncResult {
  channels: Channel[];
  vod: VodItem[];
  series: SeriesItem[];
  warnings: string[];
  token?: string;
  profileName?: string;
}

/** Stored in a channel's streamUrl until play time, when create_link turns it into a real address. */
export const STALKER_CMD_PREFIX = 'tvmate-stalker://';

const MAC_RE = /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/;
const STB_AGENT = 'Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3';
const STB_HEADERS = { 'X-User-Agent': 'Model: MAG250; Link: WiFi' } as const;
// A failed request opens a fresh session, so this only bounds how long an idle one is trusted.
const TOKEN_TTL_MS = 60 * 60 * 1000;

export function validateMacAddress(mac: string): boolean {
  return MAC_RE.test(mac.trim());
}

export function isStalkerPlaceholder(url: string): boolean {
  return url.startsWith(STALKER_CMD_PREFIX);
}

export function stalkerPlaceholderFor(cmd: string): string {
  return `${STALKER_CMD_PREFIX}${encodeURIComponent(cmd)}`;
}

export function cmdFromPlaceholder(url: string): string {
  const body = url.slice(STALKER_CMD_PREFIX.length);
  if (!body.startsWith('vod:')) return decodeURIComponent(body);
  // The episode number and the title's id follow the command, each on its own line.
  const [cmd, ...rest] = body.slice(4).split('|');
  return ['vod:' + decodeURIComponent(cmd), ...rest.map(decodeURIComponent)].join('\n');
}

export function normalizeStalkerEndpoint(raw: string): string {
  const checked = sanitizeUrl(raw);
  if (!checked.valid) {
    throw new Error(checked.error || 'Invalid Stalker portal URL.');
  }
  const u = new URL(checked.url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Stalker portal URL must use http:// or https://.');
  }
  const base = u.origin + u.pathname.replace(/\/+$/, '');
  if (base.endsWith('/portal.php') || base.endsWith('/server/load.php')) {
    return base;
  }
  return `${base}/portal.php`;
}

/** Pulls the address out of a portal command such as `ffmpeg http://host/x.ts`. */
export function urlFromCmd(cmd: string): string | undefined {
  const m = /(?:^|\s)(https?:\/\/\S+)/i.exec(cmd.trim());
  return m ? m[1] : undefined;
}

/** A command that is only a handle on the portal (needs create_link) rather than a playable address. */
export function cmdNeedsCreateLink(cmd: string): boolean {
  const url = urlFromCmd(cmd);
  if (!url) return true;
  if (/^\s*ffrt/i.test(cmd)) return true;
  try {
    const u = new URL(url);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || /\/ch\/\d+/.test(u.pathname);
  } catch {
    return true;
  }
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function asRecord(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

interface Session {
  token: string;
  at: number;
}
const sessions = new Map<string, Session>();

export function clearStalkerSessions(): void {
  sessions.clear();
  foundEndpoints.clear();
}

async function callRaw(
  endpoint: string,
  params: Record<string, string>,
  mac: string,
  token: string | undefined,
  label: string,
  timeoutMs = 30_000
): Promise<unknown> {
  mac = mac.trim().toUpperCase();
  const qs = new URLSearchParams({ ...params, JsHttpRequest: '1-xml' });
  // Some middleware versions also read the MAC from the query; it is harmless where it is ignored.
  if (!qs.has('mac')) qs.set('mac', mac);
  const url = `${endpoint}?${qs.toString()}`;
  assertNotMixedContent(url, label);

  const headers: Record<string, string> = { ...STB_HEADERS };
  if (token) headers.Authorization = `Bearer ${token}`;
  // Portals identify the box by cookie and agent, which only a native wrapper can send.
  if (hasNativeFetch()) {
    headers.Cookie = `mac=${encodeURIComponent(mac)}; stb_lang=en; timezone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`;
    headers['User-Agent'] = STB_AGENT;
    // Many portals answer only requests that look like they came from their own /c/ page.
    headers['X-User-Agent'] = 'Model: MAG250; Link: WiFi';
    headers.Referer = `${new URL(endpoint).origin}${new URL(endpoint).pathname.replace(/\/(server\/load|portal)\.php$/, '')}/c/`;
  }

  let res: Response;
  try {
    res = await fetchRetry(url, timeoutMs, { headers });
  } catch (err) {
    const problem = explainFetchError(err, url, label);
    if (problem.code === 'blocked_or_unreachable') {
      throw new NetworkProblem(
        'blocked_or_unreachable',
        `${label} was blocked. Stalker portals need a Cookie header that browsers cannot send, so they usually require a gateway that adds it. See docs/STALKER.md.`
      );
    }
    throw problem;
  }
  if (!res.ok) throw httpStatusProblem(label, res.status);
  let body: unknown;
  let text = '';
  try {
    body = parsePortalJson((text = await res.text()));
  } catch {
    throw new NetworkProblem('not_json', `${label} did not return JSON (${describeReply(text)}).`);
  }
  // Portals wrap the payload as { js: ... }; the payload itself may be an object or a bare array.
  const wrapped = asRecord(body);
  return 'js' in wrapped ? wrapped.js : body;
}

async function call(
  endpoint: string,
  params: Record<string, string>,
  mac: string,
  token: string | undefined,
  label: string,
  timeoutMs?: number
): Promise<Record<string, unknown>> {
  return asRecord(await callRaw(endpoint, params, mac, token, label, timeoutMs));
}

async function openSession(config: StalkerConfig, endpoint: string): Promise<string> {
  const key = `${endpoint}|${config.macAddress.toLowerCase()}`;
  const cached = sessions.get(key);
  if (cached && Date.now() - cached.at < TOKEN_TTL_MS) return cached.token;

  const mac = config.macAddress.trim();
  const hs = await call(endpoint, { type: 'stb', action: 'handshake', token: '' }, mac, undefined, 'The portal handshake');
  const token = typeof hs.token === 'string' ? sanitizeText(hs.token, 256) : '';
  if (!token) {
    throw new NetworkProblem('not_json', 'The portal accepted the connection but issued no session token. Check that this MAC address is registered with your provider.');
  }

  // A portal ties a MAC to the first device ID it sees, so none is invented for a new source.
  const sn = config.serialNumber?.trim() || (config.generatedIds ? (await sha256Hex(`sn:${mac}`)).slice(0, 13).toUpperCase() : '');
  const deviceId = config.deviceId?.trim() || (config.generatedIds ? (await sha256Hex(`dev:${mac}`)).toUpperCase() : '');
  const profile = (secondStep: boolean) =>
    call(
      endpoint,
      {
        type: 'stb',
        action: 'get_profile',
        hd: '1',
        stb_type: 'MAG250',
        sn,
        device_id: deviceId,
        device_id2: deviceId,
        auth_second_step: secondStep ? '1' : '0',
        num_banks: '2',
        ver: 'ImageDescription: 0.2.18-r14-pub-250; PORTAL version: 5.5.0',
      },
      mac,
      token,
      'The portal profile'
    );

  let answer = await profile(false);
  if (Number(answer.status) === 2) {
    if (!config.username || !config.password) {
      throw new Error('This portal asks for a username and password. Edit the source and enter them.');
    }
    const accepted = await callRaw(
      endpoint,
      { type: 'stb', action: 'do_auth', login: config.username, password: config.password, device_id: deviceId, device_id2: deviceId },
      mac,
      token,
      'The portal login'
    );
    if (!accepted) throw new Error('The portal rejected the username or password.');
    answer = await profile(true);
  }
  // Clones often send no status at all, which counts as accepted.
  if (Number(answer.status || 0) !== 0) {
    const reason = sanitizeText(String(answer.block_msg || answer.msg || '').replace(/<[^>]*>/g, ' '), 200).trim();
    throw new Error(`The portal refused this device${reason ? `: ${reason}` : '. Check the subscription with your provider.'}`);
  }

  sessions.set(key, { token, at: Date.now() });
  return token;
}

const foundEndpoints = new Map<string, string>();

/** The addresses portals commonly answer on. An explicit .php address is used as typed. */
export function stalkerEndpointCandidates(raw: string): string[] {
  const first = normalizeStalkerEndpoint(raw);
  const typed = new URL(sanitizeUrl(raw).url);
  if (typed.pathname.endsWith('.php')) return [first];
  // People usually paste the portal page (".../c/"); the API sits one level up.
  const root = (typed.origin + typed.pathname).replace(/\/+$/, '').replace(/\/c$/, '');
  return [...new Set([
    `${root}/portal.php`,
    `${root}/server/load.php`,
    `${root}/c/portal.php`,
    `${typed.origin}/stalker_portal/server/load.php`,
    `${typed.origin}/portal.php`,
    first,
  ])];
}

/** Opens a session on the first candidate that speaks the portal API. */
async function connect(config: StalkerConfig): Promise<{ endpoint: string; token: string }> {
  const known = foundEndpoints.get(config.portalUrl);
  let firstError: unknown;
  const tried: string[] = [];
  for (const endpoint of known ? [known] : stalkerEndpointCandidates(config.portalUrl)) {
    try {
      const token = await openSession(config, endpoint);
      foundEndpoints.set(config.portalUrl, endpoint);
      return { endpoint, token };
    } catch (err) {
      firstError ??= err;
      // Only a wrong path is worth another try; an unreachable host is not.
      const wrongPath = err instanceof NetworkProblem && !['blocked_or_unreachable', 'timeout'].includes(err.code);
      if (!wrongPath) throw err;
      tried.push(`${new URL(endpoint).pathname}: ${(err as Error).message.replace(/^The portal handshake /, '')}`);
    }
  }
  if (firstError instanceof NetworkProblem && tried.length > 1) {
    throw new NetworkProblem(firstError.code, `No portal found. ${tried.join(' | ')}`);
  }
  throw firstError;
}

export async function testStalkerConnection(config: StalkerConfig): Promise<{
  ok: boolean;
  message: string;
  token?: string;
}> {
  if (!validateMacAddress(config.macAddress)) {
    return { ok: false, message: 'MAC address must follow AA:BB:CC:DD:EE:FF format.' };
  }
  try {
    const { token } = await connect(config);
    return { ok: true, message: 'Handshake and profile verified with the Stalker portal.', token };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'The portal could not be reached.' };
  }
}

/** Portals drop tokens at will (another device, a restart), so a failure gets one fresh session. */
async function withSession<T>(config: StalkerConfig, run: (endpoint: string, token: string) => Promise<T>): Promise<T> {
  const first = await connect(config);
  try {
    return await run(first.endpoint, first.token);
  } catch {
    sessions.delete(`${first.endpoint}|${config.macAddress.toLowerCase()}`);
    const next = await connect(config);
    return run(next.endpoint, next.token);
  }
}

/** Some portals refuse the all-channels call but still hand channels out page by page. */
async function pagedChannels(endpoint: string, mac: string, token: string): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (let p = 1; p <= MAX_VOD_PAGES; p++) {
    const res = await call(endpoint, { type: 'itv', action: 'get_ordered_list', genre: '*', sortby: 'number', p: String(p) }, mac, token, 'The channel list');
    const data = Array.isArray(res.data) ? res.data : [];
    rows.push(...data);
    if (!data.length || rows.length >= Number(res.total_items || 0)) break;
  }
  return rows;
}

/** Command of a movie, which is resolved with type=vod instead of type=itv. */
const VOD_CMD = 'vod:';
const MAX_VOD_PAGES = 5000;
/** Stands in for a command when the file has to be looked up at play time: `file-of;title;season;episode`. */
const FILE_OF = 'file-of;';
/** Marks a show that came from the movie catalog, which is browsed with type=vod. */
const VOD_SHOW = 'vod-';

/** Portals often give posters relative to their own address. */
function artwork(row: Record<string, unknown>, endpoint: string): string | undefined {
  const raw = String(row.screenshot_uri || row.cover_big || row.cover || '').trim();
  if (!raw) return undefined;
  try {
    const checked = sanitizeUrl(new URL(raw, endpoint).toString());
    return checked.valid ? checked.url : undefined;
  } catch {
    return undefined;
  }
}

const PARALLEL_PAGES = 6;

/**
 * Movies and series both arrive a page at a time (usually 14). A page that keeps failing is counted and
 * skipped, so one bad reply does not cost the rest of the library.
 */
async function loadPaged(
  type: 'vod' | 'series',
  label: string,
  endpoint: string,
  mac: string,
  token: string,
  onRows?: (rows: Record<string, unknown>[], categories: Map<string, string>) => Promise<void>
) {
  const categories = new Map<string, string>();
  const rows: Record<string, unknown>[] = [];
  const warnings: string[] = [];
  try {
    const list = await callRaw(endpoint, { type, action: 'get_categories' }, mac, token, `The ${label} categories`);
    for (const row of Array.isArray(list) ? list : []) {
      const r = asRecord(row);
      if (typeof r.title === 'string') categories.set(String(r.id), sanitizeText(r.title, 80));
    }
  } catch {
    // Categories only group titles.
  }
  const page = (p: number, category = '*') => {
    const ask = () => call(endpoint, { type, action: 'get_ordered_list', category, sortby: 'added', p: String(p) }, mac, token, `The ${label} list`);
    return ask().catch(ask);
  };
  const add = (payload: Record<string, unknown>) => {
    if (Array.isArray(payload.data)) rows.push(...payload.data.map(asRecord));
  };
  let failed = 0;
  try {
    const head = await page(1);
    add(head);
    const size = Number(head.max_page_items) || rows.length;
    const pages = size ? Math.ceil((Number(head.total_items) || 0) / size) : 1;
    const last = Math.min(pages, MAX_VOD_PAGES);
    for (let p = 2; p <= last; p += PARALLEL_PAGES) {
      const batch = Array.from({ length: Math.min(PARALLEL_PAGES, last - p + 1) }, (_, i) => page(p + i));
      for (const result of await Promise.allSettled(batch)) {
        if (result.status === 'fulfilled') add(result.value);
        else failed++;
      }
      // A big library shows up as it arrives instead of all at the end.
      if ((p - 2) % (PARALLEL_PAGES * 25) === 0 && p + PARALLEL_PAGES <= last) await onRows?.(rows, categories);
      // A portal that has stopped answering is not asked hundreds more times.
      if (failed >= PARALLEL_PAGES * 3) break;
    }
    // Some portals answer `*` with nothing and only list titles one category at a time.
    if (!rows.length) {
      for (const id of categories.keys()) {
        if (id === '*') continue;
        for (let p = 1; p <= MAX_VOD_PAGES; p++) {
          const res = await page(p, id);
          const before = rows.length;
          add(res);
          // Rows listed this way do not always say which category they are in.
          for (const row of rows.slice(before)) row.category_id ??= id;
          const got = rows.length - before;
          if (!got || got < (Number(res.max_page_items) || got + 1) || p * got >= Number(res.total_items || 0)) break;
        }
      }
    }
    if (failed) warnings.push(`The ${label} list did not load completely (${failed} or more pages failed). Refresh to try again.`);
    if (pages > MAX_VOD_PAGES) warnings.push(`Only the newest ${rows.length} titles were loaded from the ${label} list.`);
  } catch (err) {
    // Portals without this section are normal, so only the movie list is worth a warning.
    if (type === 'vod') warnings.push(`Movies did not load completely: ${err instanceof Error ? err.message : 'unknown error'}`);
  }
  return { rows, categories, warnings };
}

function shared(row: Record<string, unknown>, endpoint: string, categories: Map<string, string>, fallback: string) {
  return {
    adult: String(row.censored) === '1' || undefined,
    rating: sanitizeText(row.rating_mpaa || row.age || '', 16) || undefined,
    poster: artwork(row, endpoint),
    category: categories.get(String(row.category_id)) || fallback,
    description: sanitizeText(row.description || '', 600) || undefined,
    year: sanitizeText(row.year || '', 20) || undefined,
  };
}

type Paged = Pick<Awaited<ReturnType<typeof loadPaged>>, 'rows' | 'categories'>;
export type LibraryPart = { vod: VodItem[]; series: SeriesItem[] };

async function loadStalkerLibrary(sourceId: string, endpoint: string, mac: string, token: string, onPart?: (part: LibraryPart) => Promise<void>) {
  const none: Paged = { rows: [], categories: new Map() };
  const movies = await loadPaged('vod', 'movie', endpoint, mac, token,
    onPart && ((rows, categories) => onPart(mapLibrary(sourceId, endpoint, { rows, categories }, none))));
  const shows = await loadPaged('series', 'series', endpoint, mac, token);
  return { ...mapLibrary(sourceId, endpoint, movies, shows), warnings: [...movies.warnings, ...shows.warnings] };
}

/** Asks the portal itself, for titles that have not been downloaded or did not fit. */
export async function searchStalkerLibrary(config: StalkerConfig, sourceId: string, query: string): Promise<LibraryPart> {
  return withSession(config, async (endpoint, token) => {
    const find = async (type: 'vod' | 'series'): Promise<Paged> => {
      const rows: Record<string, unknown>[] = [];
      for (let p = 1; p <= 3; p++) {
        const res = await call(endpoint, { type, action: 'get_ordered_list', category: '*', search: query, sortby: 'added', p: String(p) }, config.macAddress.trim(), token, 'Search').catch(() => undefined);
        const batch = Array.isArray(res?.data) ? res.data.map(asRecord) : [];
        rows.push(...batch);
        if (!batch.length || rows.length >= Number(res?.total_items || 0)) break;
      }
      // Some portals ignore the search word and send everything; keep only what matches.
      const q = query.toLowerCase();
      return { rows: rows.filter((r) => String(r.name ?? '').toLowerCase().includes(q)), categories: new Map() };
    };
    return mapLibrary(sourceId, endpoint, await find('vod'), await find('series'));
  });
}

function mapLibrary(sourceId: string, endpoint: string, movies: Paged, shows: Paged): LibraryPart {
  const vod: VodItem[] = [];
  const seenSeries = new Set<string>();
  const series: SeriesItem[] = shows.rows.filter((r) => r.id !== undefined).map((row) => {
    const id = `${sourceId}_stk_series_${row.id}`;
    seenSeries.add(id);
    return {
      id,
      sourceId,
      title: sanitizeText(row.name, 180) || 'Untitled Series',
      seasons: [],
      ...shared(row, endpoint, shows.categories, 'Series'),
    };
  });
  for (const row of movies.rows) {
    if (String(row.is_series) === '1') {
      // Some portals list series inside the VOD catalog instead of type=series.
      if (row.id !== undefined) {
        const id = `${sourceId}_stk_series_${VOD_SHOW}${row.id}`;
        if (!seenSeries.has(id)) {
          seenSeries.add(id);
          series.push({
            id,
            sourceId,
            title: sanitizeText(row.name, 180) || 'Untitled Series',
            seasons: [],
            ...shared(row, endpoint, movies.categories, 'Series'),
          });
        }
      }
      continue;
    }
    const cmd = typeof row.cmd === 'string' ? row.cmd.trim() : '';
    // Some portals list a film without a command; its file is asked for when it is played.
    if (!cmd && row.id === undefined) continue;
    vod.push({
      id: `${sourceId}_stk_vod_${row.id ?? vod.length + 1}`,
      sourceId,
      title: sanitizeText(row.name, 180) || 'Untitled Movie',
      streamUrl: `${STALKER_CMD_PREFIX}${VOD_CMD}${encodeURIComponent(cmd || `${FILE_OF}${row.id};0;0`)}${
        row.id === undefined ? '' : `||${encodeURIComponent(String(row.id))}`
      }`,
      formatHint: 'unknown',
      addedAt: Date.parse(String(row.added)) || Date.now(),
      ...shared(row, endpoint, movies.categories, 'Movies'),
    });
  }
  return { vod, series };
}

/** Every page of one folder inside a show or film. */
async function folder(
  endpoint: string,
  mac: string,
  token: string,
  type: 'vod' | 'series',
  movie: string,
  season: string,
  episode: string,
  label: string
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let p = 1; p <= MAX_VOD_PAGES; p++) {
    const res = await call(
      endpoint,
      { type, action: 'get_ordered_list', movie_id: movie, season_id: season, episode_id: episode, p: String(p) },
      mac,
      token,
      label
    );
    const batch = Array.isArray(res.data) ? res.data.map(asRecord) : [];
    rows.push(...batch);
    const total = Number(res.total_items) || 0;
    const size = Number(res.max_page_items) || batch.length;
    if (!batch.length || (total > 0 && rows.length >= total) || (total === 0 && batch.length < size)) break;
  }
  return rows;
}

const flag = (value: unknown) => value === true || value === 1 || value === '1' || value === 'true';
const lastNumber = (value: unknown) => Number(/(\d+)\s*$/.exec(String(value ?? ''))?.[1]) || 0;

/**
 * Portals lay out a show in one of two ways: each season row carries its episode numbers and one shared
 * command, or seasons and episodes are folders and the file is found only when an episode is opened.
 */
async function readSeasons(
  endpoint: string,
  mac: string,
  token: string,
  type: 'vod' | 'series',
  showId: string,
  seriesId: string,
  sourceId: string
): Promise<Season[]> {
  const rows = await folder(endpoint, mac, token, type, showId, '0', '0', 'The season list');
  const seasons: Season[] = [];
  for (const [i, row] of rows.entries()) {
    const numbers = Array.isArray(row.series) ? row.series.map(Number).filter(Boolean) : [];
    const shared = typeof row.cmd === 'string' && numbers.length > 0;
    if (!shared && !flag(row.is_season)) continue;
    const seasonNumber = Number(row.season_number) || lastNumber(row.name) || i + 1;
    const found: { n: number; title?: string; stored: string }[] = shared
      ? numbers.map((n) => ({ n, stored: `${encodeURIComponent(String(row.cmd))}|${n}` }))
      : (await folder(endpoint, mac, token, type, showId, String(row.id), '0', 'The episode list'))
          .filter((e) => e.id !== undefined && !flag(e.is_season) && (flag(e.is_episode) || e.series_number !== undefined))
          .map((e, j) => ({
            n: Number(e.series_number) || lastNumber(e.name) || j + 1,
            title: sanitizeText(e.name, 180) || undefined,
            stored: encodeURIComponent(`${FILE_OF}${showId};${row.id};${e.id}`),
          }));
    if (!found.length) continue;
    seasons.push({
      seasonNumber,
      title: sanitizeText(row.name, 80) || `Season ${seasonNumber}`,
      episodes: found
        .sort((a, b) => a.n - b.n)
        .map(({ n, title, stored }) => ({
          id: `${seriesId}_s${seasonNumber}e${n}`,
          seasonNumber,
          episodeNumber: n,
          title: title ?? `Episode ${n}`,
          streamUrl: `${STALKER_CMD_PREFIX}${VOD_CMD}${stored}`,
          formatHint: 'unknown' as const,
          sourceId,
        })),
    });
  }
  return seasons.sort((a, b) => a.seasonNumber - b.seasonNumber);
}

/** Seasons are asked for when a show is opened. */
export async function fetchStalkerSeasons(config: StalkerConfig, seriesId: string): Promise<Season[]> {
  const [sourceId, key] = seriesId.split('_stk_series_');
  const fromMovies = key.startsWith(VOD_SHOW);
  const showId = fromMovies ? key.slice(VOD_SHOW.length) : key;
  const mac = config.macAddress.trim();
  return withSession(config, async (endpoint, token) => {
    // Shows saved by earlier versions carry no marker, so both catalogs are tried.
    for (const type of fromMovies ? (['vod'] as const) : (['series', 'vod'] as const)) {
      const seasons = await readSeasons(endpoint, mac, token, type, showId, seriesId, sourceId);
      if (seasons.length) return seasons;
    }
    throw new Error('The portal listed no episodes for this show.');
  });
}

export async function syncStalkerSource(
  sourceId: string,
  config: StalkerConfig,
  onChannels?: (channels: Channel[]) => Promise<unknown>,
  onPart?: (part: LibraryPart) => Promise<void>
): Promise<StalkerSyncResult> {
  if (!validateMacAddress(config.macAddress)) throw new Error('MAC address must follow AA:BB:CC:DD:EE:FF format.');
  const mac = config.macAddress.trim();
  const { endpoint, token } = await connect(config);

  const genres = new Map<string, string>();
  try {
    const g = await callRaw(endpoint, { type: 'itv', action: 'get_genres' }, mac, token, 'The genre list');
    const list: unknown[] = Array.isArray(g) ? g : Array.isArray(asRecord(g).data) ? (asRecord(g).data as unknown[]) : [];
    for (const row of list) {
      const r = asRecord(row);
      if (r.id !== undefined && typeof r.title === 'string') genres.set(String(r.id), sanitizeText(r.title, 80));
    }
  } catch {
    // Genres only label groups; channels are still useful without them.
  }

  let rows: unknown[] = [];
  try {
    const payload = await call(endpoint, { type: 'itv', action: 'get_all_channels' }, mac, token, 'The channel list', 90_000);
    rows = Array.isArray(payload.data) ? payload.data : [];
  } catch {
    // Fall through to the paged list, which reports its own error.
  }
  if (!rows.length) rows = await pagedChannels(endpoint, mac, token);

  const channels: Channel[] = [];
  rows.forEach((entry, idx) => {
    const row = asRecord(entry);
    const cmd = typeof row.cmd === 'string' ? row.cmd.trim() : '';
    if (!cmd) return;

    let streamUrl: string;
    let formatHint: Channel['formatHint'] = 'unknown';
    if (String(row.use_http_tmp_link) === '1' || cmdNeedsCreateLink(cmd)) {
      streamUrl = stalkerPlaceholderFor(cmd);
    } else {
      const direct = sanitizeUrl(urlFromCmd(cmd) ?? '');
      if (!direct.valid) return;
      streamUrl = direct.url;
      if (direct.url.includes('.m3u8')) formatHint = 'hls';
    }

    const logo = typeof row.logo === 'string' && row.logo ? sanitizeUrl(row.logo) : null;
    const genreId = row.tv_genre_id !== undefined ? String(row.tv_genre_id) : '';
    channels.push({
      id: `${sourceId}_stk_${row.id ?? idx + 1}`,
      sourceId,
      number: Number(row.number) || idx + 1,
      order: idx + 1,
      numberFromSource: Number(row.number) > 0,
      name: sanitizeText(row.name, 160) || `Channel ${idx + 1}`,
      streamUrl,
      formatHint,
      logo: logo?.valid ? logo.url : undefined,
      adult: String(row.censored) === '1' || undefined,
      group: genres.get(genreId) || (genreId ? `Genre ${sanitizeText(genreId, 40)}` : 'Stalker TV'),
      epgId: sanitizeText(typeof row.xmltv_id === 'string' ? row.xmltv_id : '', 120) || undefined,
    });
  });

  // Channels are usable now; the library can take minutes on a large portal.
  await onChannels?.(channels);
  const library = await loadStalkerLibrary(sourceId, endpoint, mac, token, onPart);
  return { channels, ...library, token };
}

/** Asks the portal for the real, short-lived address behind a channel command. */
export async function resolveStalkerStream(config: StalkerConfig, stored: string): Promise<string> {
  const type = stored.startsWith(VOD_CMD) ? 'vod' : 'itv';
  const [cmd, episode, titleId] = (type === 'vod' ? stored.slice(VOD_CMD.length) : stored).split('\n');
  const mac = config.macAddress.trim();
  return withSession(config, async (endpoint, token) => {
    let reason = '';
    const createLink = async (command: string): Promise<string | undefined> => {
      const link = await call(
        endpoint,
        { type, action: 'create_link', cmd: command, ...(episode ? { series: episode } : {}), forced_storage: 'undefined', disable_ip_check: '0' },
        mac,
        token,
        'The stream request'
      );
      let resolved = typeof link.cmd === 'string' ? urlFromCmd(link.cmd) : undefined;
      // Some portals send back an empty stream= value; the original command still has the number.
      const id = /[?&]stream=(\d+)/.exec(command)?.[1] ?? /\/ch\/(\d+)/.exec(command)?.[1];
      if (resolved && id) resolved = resolved.replace(/([?&]stream=)(?=&|$)/, `$1${id}`);
      const checked = resolved ? sanitizeUrl(resolved) : null;
      if (checked?.valid) return checked.url;
      reason = sanitizeText(String(link.error || ''), 60) || reason;
      return undefined;
    };
    /** Many portals only make a link for `/media/file_<id>.mpg`, the id of a file inside the title. */
    const fromFiles = async (movie: string, season: string, episodeId: string) => {
      const files = (await folder(endpoint, mac, token, 'vod', movie, season, episodeId, 'The file list'))
        // A portal that ignores movie_id answers with its whole catalog; only real files are accepted.
        .filter((f) => f.id !== undefined && (flag(f.is_file) || String(f.video_id) === movie));
      for (const file of files.slice(0, 3)) {
        const url =
          (await createLink(`/media/file_${file.id}.mpg`)) ??
          (typeof file.cmd === 'string' && file.cmd ? await createLink(file.cmd) : undefined);
        if (url) return url;
      }
      return undefined;
    };

    let url: string | undefined;
    if (cmd.startsWith(FILE_OF)) {
      const [movie, season, episodeId] = cmd.slice(FILE_OF.length).split(';');
      url = await fromFiles(movie, season, episodeId);
    } else {
      url = await createLink(cmd);
      // Movies saved by earlier versions have no id stored, but /media/<id>.mpg carries it.
      const movie = titleId || /^\/media\/(\d+)\./.exec(cmd)?.[1];
      if (!url && type === 'vod' && !episode && movie) url = await fromFiles(movie, '0', '0');
    }
    if (!url) {
      throw new Error(
        `The portal did not return a stream address${reason ? ` (${reason})` : ''}. The title may be unavailable, the subscription may have expired or the MAC address may be in use on another device.`
      );
    }
    // Stream servers often refuse a player that does not look like the box. Only a wrapper's player can say so.
    return hasNativeFetch() ? `${url}|User-Agent=${encodeURIComponent(STB_AGENT)}` : url;
  });
}
