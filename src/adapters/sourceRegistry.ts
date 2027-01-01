import { openDeviceSecret } from '../security/deviceSecret';
import { fetchRetry } from '../net/retry';
import { splitSeries } from './m3uSeries';
import { assertNotMixedContent, explainFetchError, httpStatusProblem, NetworkProblem } from '../net/diagnose';
import { localDb } from '../db/indexedDb';
import { credentialVault } from '../security/cryptoVault';
import type { Channel, MediaSource, SeriesItem, VodItem } from '../types/media';
import { parseM3uAsync } from './parseM3uAsync';
import {
  cmdFromPlaceholder,
  isStalkerPlaceholder,
  fetchStalkerSeasons,
  searchStalkerLibrary,
  resolveStalkerStream,
  syncStalkerSource,
  testStalkerConnection,
} from './stalkerAdapter';
import { parseXmltv } from './xmltvAdapter';
import {
  fetchXtreamXmltv,
  fillXtreamCredentials,
  hasXtreamCredentialTokens,
  syncXtreamSource,
  testXtreamConnection,
} from './xtreamAdapter';

export interface SourceSyncOutcome {
  source: MediaSource;
  warnings: string[];
}

const FETCH_TIMEOUT_MS = 45_000;
const MAX_TEXT_BYTES = 80 * 1024 * 1024;

async function fetchText(url: string, label: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<string> {
  assertNotMixedContent(url, label);
  let res: Response;
  try {
    res = await fetchRetry(url, timeoutMs);
  } catch (err) {
    throw explainFetchError(err, url, label);
  }
  if (!res.ok) throw httpStatusProblem(label, res.status);
  if (Number(res.headers.get('content-length') || 0) > MAX_TEXT_BYTES) {
    throw new NetworkProblem('too_large', `${label} is larger than 80 MB, which is too big to process in the browser.`);
  }
  return res.text();
}

export async function resolveSourceSecret(source: MediaSource): Promise<string> {
  if (!source.secretRefId) return '';
  const cached = credentialVault.getSessionSecret(source.secretRefId);
  if (cached !== undefined) return cached;

  const encrypted = await localDb.getVaultSecret(source.secretRefId);
  const onDevice = !encrypted && source.deviceSecret ? await openDeviceSecret(source.deviceSecret) : undefined;
  if (onDevice !== undefined) return onDevice;
  if (!encrypted) {
    throw new Error(
      `The password for "${source.name}" was only kept for the previous session. Edit the source and enter it again, or enable the encrypted vault in Settings to keep it between visits.`
    );
  }

  if (!credentialVault.isUnlocked()) {
    throw new Error(
      `Credentials for "${source.name}" are encrypted in the vault. Unlock the Vault in Settings first.`
    );
  }
  return credentialVault.decryptSecret(encrypted);
}

/**
 * Fills provider credentials into a stored stream URL right before playback.
 * URLs without placeholders are returned unchanged.
 */
export function streamNeedsResolution(url: string): boolean {
  return isStalkerPlaceholder(url) || hasXtreamCredentialTokens(url);
}

async function stalkerConfig(source: MediaSource, password?: string) {
  return {
    portalUrl: source.url!,
    macAddress: source.macAddress!,
    username: source.username,
    password: password ?? (await resolveSourceSecret(source)),
    deviceId: source.stalkerDeviceId,
    serialNumber: source.stalkerSerial,
    generatedIds: source.stalkerGeneratedIds ?? Boolean(source.lastSyncedAt),
  };
}

export const loadStalkerSeasons = async (source: MediaSource, seriesId: string) =>
  fetchStalkerSeasons(await stalkerConfig(source), seriesId);

export async function resolveStreamUrl(url: string, sourceId: string, sources: MediaSource[]): Promise<string> {
  if (isStalkerPlaceholder(url)) {
    const portal = sources.find((s) => s.id === sourceId);
    if (!portal || portal.type !== 'stalker' || !portal.url || !portal.macAddress) {
      throw new Error('The source for this stream was removed, so it can no longer be played.');
    }
    return resolveStalkerStream(await stalkerConfig(portal), cmdFromPlaceholder(url));
  }
  if (!hasXtreamCredentialTokens(url)) return url;
  const source = sources.find((s) => s.id === sourceId);
  if (!source || source.type !== 'xtream' || !source.username) {
    throw new Error('The source for this stream was removed, so it can no longer be played.');
  }
  const password = await resolveSourceSecret(source);
  if (!password) throw new Error(`No saved password for "${source.name}". Edit the source and enter it again.`);
  return fillXtreamCredentials(url, source.username, password);
}

export async function testSourceConnection(
  source: MediaSource,
  overrideSecret?: string
): Promise<{ ok: boolean; message: string }> {
  if (source.type === 'xtream') {
    const password = overrideSecret ?? (await resolveSourceSecret(source));
    if (!source.url || !source.username || !password) {
      return { ok: false, message: 'Portal URL, username, and password are required.' };
    }
    return testXtreamConnection({
      portalUrl: source.url,
      username: source.username,
      password,
      preferHls: source.config?.preferHlsOutput ?? true,
    });
  }

  if (source.type === 'stalker') {
    if (!source.url || !source.macAddress) {
      return { ok: false, message: 'Portal URL and MAC address are required.' };
    }
    return testStalkerConnection(await stalkerConfig(source, overrideSecret));
  }

  if (source.type === 'm3u' || source.type === 'xmltv') {
    if (!source.url) {
      return { ok: true, message: 'Local imported file source is active.' };
    }
    try {
      assertNotMixedContent(source.url, 'This playlist');
      const res = await fetch(source.url, { method: 'GET', signal: AbortSignal.timeout(20_000) });
      // Only the status matters here; do not pull a multi-megabyte playlist just to test it.
      void res.body?.cancel().catch(() => {});
      if (!res.ok) {
        return { ok: false, message: httpStatusProblem('The server', res.status).message };
      }
      return { ok: true, message: `Endpoint reachable (HTTP ${res.status}).` };
    } catch (err) {
      return { ok: false, message: explainFetchError(err, source.url, 'This playlist').message };
    }
  }

  if (source.type === 'direct') {
    return { ok: Boolean(source.url), message: source.url ? 'Direct media link ready.' : 'Missing URL.' };
  }

  return { ok: true, message: 'Source configured.' };
}

/** Panels differ in which get.php options they accept, so a refusal is retried with the other common ones. */
export function getPhpVariants(raw: string): string[] {
  const url = new URL(raw);
  if (!url.pathname.endsWith('/get.php')) return [raw];
  const options = [['m3u_plus', 'ts'], ['m3u_plus', 'm3u8'], ['m3u', 'ts'], [null, null]];
  return [...new Set([raw, ...options.map(([type, output]) => {
    const next = new URL(raw);
    for (const [key, value] of [['type', type], ['output', output]] as const) {
      if (value) next.searchParams.set(key, value);
      else next.searchParams.delete(key);
    }
    return next.toString();
  })])];
}

/** The server answered, but with no playlist in it. */
class EmptyPlaylist extends Error {}

/**
 * Stores one section of a source. A refresh that comes back empty where there was content is far more
 * often a provider hiccup than a real removal, so the saved copy stays and the person is told.
 */
async function storeSection<T>(
  label: string,
  items: T[],
  saved: () => Promise<{ sourceId: string }[]>,
  replace: (items: T[]) => Promise<void>,
  sourceId: string,
  replaceAll: boolean,
  warnings: string[]
): Promise<number> {
  if (!items.length && !replaceAll) {
    const kept = (await saved()).filter((row) => row.sourceId === sourceId).length;
    if (kept) {
      warnings.push(`The provider sent no ${label} this time, so the ${kept} saved earlier were kept.`);
      return kept;
    }
  }
  await replace(items);
  return items.length;
}

const isPartial = (warnings: string[]) => warnings.some((w) => /did not load|were kept/.test(w));

const storeChannels = (id: string, items: Channel[], all: boolean, warnings: string[]) =>
  storeSection('channels', items, () => localDb.getChannels(), (x) => localDb.replaceSourceChannels(id, x), id, all, warnings);
const storeVod = (id: string, items: VodItem[], all: boolean, warnings: string[]) =>
  storeSection('movies', items, () => localDb.getVod(), (x) => localDb.replaceSourceVod(id, x), id, all, warnings);
const storeSeries = (id: string, items: SeriesItem[], all: boolean, warnings: string[]) =>
  storeSection('series', items, () => localDb.getSeries(), (x) => localDb.replaceSourceSeries(id, x), id, all, warnings);

function getPhpLogin(raw: string) {
  const url = new URL(raw);
  const username = url.searchParams.get('username');
  const password = url.searchParams.get('password');
  if (!url.pathname.endsWith('/get.php') || !username || !password) return null;
  return {
    portalUrl: url.origin + url.pathname.slice(0, -'/get.php'.length),
    username,
    password,
    preferHls: !['ts', 'mpegts'].includes(url.searchParams.get('output') ?? ''),
  };
}

async function fetchPlaylist(raw: string): Promise<string> {
  let firstError: unknown;
  for (const candidate of getPhpVariants(raw)) {
    try {
      const text = await fetchText(candidate, 'Playlist');
      // A panel can answer get.php with 200 and nothing in it; the other options are worth a try.
      if (new URL(candidate).pathname.endsWith('/get.php') && !/#EXTINF/i.test(text)) {
        firstError ??= new EmptyPlaylist('The provider returned an empty playlist.');
        continue;
      }
      return text;
    } catch (err) {
      firstError ??= err;
      if (!(err instanceof NetworkProblem) || err.code !== 'http_status') throw err;
    }
  }
  throw firstError;
}

/** Some panels turn off playlist downloads (get.php) but still answer the Xtream API with the same login. */
async function syncGetPhpAsXtream(source: MediaSource, cause: unknown, replaceAll: boolean): Promise<SourceSyncOutcome | null> {
  const refused = cause instanceof NetworkProblem && cause.code === 'http_status';
  if (!(refused || cause instanceof EmptyPlaylist) || !source.url) return null;
  const login = getPhpLogin(source.url);
  if (!login) return null;
  const { portalUrl, username, password } = login;

  const synced = await syncXtreamSource(source.id, login).catch(() => null);
  if (!synced || (!synced.channels.length && !synced.vod.length)) return null;

  // A playlist source keeps complete addresses, as the downloaded file would have.
  const fill = (value: string) => fillXtreamCredentials(value, username, password);
  const channels = synced.channels.map((c) => ({
    ...c,
    streamUrl: fill(c.streamUrl),
    catchupTemplate: c.catchupTemplate && fill(c.catchupTemplate),
  }));
  const vod = synced.vod.map((v) => ({ ...v, streamUrl: fill(v.streamUrl) }));
  const warnings = [
    'The playlist download gave nothing, so channels and movies were loaded through the Xtream API. Add it as an Xtream source to get series too.',
    ...synced.warnings,
  ];
  const live = await storeChannels(source.id, channels, replaceAll, warnings);
  const movies = await storeVod(source.id, vod, replaceAll, warnings);
  await localDb.replaceSourceSeries(source.id, []);

  let epg = 0;
  try {
    const parsed = parseXmltv(await fetchXtreamXmltv({ portalUrl, username, password }), source.id);
    await localDb.replaceSourceEpg(source.id, parsed.programs);
    epg = parsed.programs.length;
  } catch {
    warnings.push('The provider guide was not available.');
  }

  const updated: MediaSource = {
    ...source,
    lastSyncedAt: Date.now(),
    status: { state: 'connected', message: 'Loaded through the Xtream API', checkedAt: Date.now(), partial: isPartial(warnings) },
    itemCounts: { live, vod: movies, series: 0, epg },
  };
  await localDb.saveSource(updated);
  return { source: updated, warnings };
}

export async function refreshSourceData(
  source: MediaSource,
  options?: { overrideSecret?: string; rawPlaylistText?: string; rawXmltvText?: string; replaceAll?: boolean }
): Promise<SourceSyncOutcome> {
  const warnings: string[] = [];
  // A newly pointed or newly imported source must not keep items from the old one.
  const replaceAll = Boolean(options?.replaceAll || options?.rawPlaylistText);

  if (source.type === 'm3u') {
    let text = options?.rawPlaylistText || '';
    if (!text && source.url) {
      try {
        text = await fetchPlaylist(source.url);
      } catch (err) {
        const viaXtream = await syncGetPhpAsXtream(source, err, replaceAll);
        if (viaXtream) return viaXtream;
        throw err;
      }
    }
    if (!text) {
      throw new Error('No playlist URL or imported M3U file content available to refresh.');
    }

    const parsed = await parseM3uAsync(text, source.id);
    warnings.push(...parsed.warnings);

    // Some panels leave movies out of the playlist but still list them through the Xtream API.
    let movies = parsed.vod;
    const login = !movies.length && !options?.rawPlaylistText && source.url ? getPhpLogin(source.url) : null;
    if (login) {
      const api = await syncXtreamSource(source.id, login).catch(() => null);
      movies = (api?.vod ?? []).map((v) => ({ ...v, streamUrl: fillXtreamCredentials(v.streamUrl, login.username, login.password) }));
    }

    const live = await storeChannels(source.id, parsed.channels, replaceAll, warnings);
    const split = splitSeries(movies, source.id);
    const vodCount = await storeVod(source.id, split.movies, replaceAll, warnings);
    const seriesCount = await storeSeries(source.id, split.series, replaceAll, warnings);

    let epgCount = 0;
    const epgUrl = source.xmltvUrl || parsed.detectedEpgUrls[0];
    if (epgUrl) {
      try {
        const xml = await fetchText(epgUrl, 'XMLTV guide', 90_000);
        const epgParsed = parseXmltv(xml, source.id);
        await localDb.replaceSourceEpg(source.id, epgParsed.programs);
        epgCount = epgParsed.programs.length;
      } catch (err) {
        warnings.push(
          `Associated XMLTV guide was skipped: ${err instanceof Error ? err.message : 'unknown error'}`
        );
      }
    }

    const updated: MediaSource = {
      ...source,
      lastSyncedAt: Date.now(),
      status: { state: 'connected', message: 'Playlist synced', checkedAt: Date.now(), partial: isPartial(warnings) },
      itemCounts: {
        live,
        vod: vodCount,
        series: seriesCount,
        epg: epgCount,
      },
    };
    await localDb.saveSource(updated);
    return { source: updated, warnings };
  }

  if (source.type === 'xmltv') {
    let xml = options?.rawXmltvText || '';
    if (!xml && source.url) {
      xml = await fetchText(source.url, 'XMLTV guide', 90_000);
    }
    if (!xml) throw new Error('No XMLTV URL or file content available.');

    const parsed = parseXmltv(xml, source.id);
    await localDb.replaceSourceEpg(source.id, parsed.programs);

    const updated: MediaSource = {
      ...source,
      lastSyncedAt: Date.now(),
      status: { state: 'connected', message: 'XMLTV guide synced', checkedAt: Date.now() },
      itemCounts: { live: 0, vod: 0, series: 0, epg: parsed.programs.length },
    };
    await localDb.saveSource(updated);
    return { source: updated, warnings };
  }

  if (source.type === 'xtream') {
    const password = options?.overrideSecret ?? (await resolveSourceSecret(source));
    if (!source.url || !source.username || !password) {
      throw new Error('Xtream source is missing portal URL, username, or password.');
    }

    const synced = await syncXtreamSource(source.id, {
      portalUrl: source.url,
      username: source.username,
      password,
      preferHls: source.config?.preferHlsOutput ?? true,
    });

    warnings.push(...synced.warnings);
    const live = await storeChannels(source.id, synced.channels, replaceAll, warnings);
    const vodPartial = synced.warnings.some((w) => w.startsWith('The movie list did not load completely') || w.startsWith('Movies did not load completely'));
    const seriesPartial = synced.warnings.some((w) => w.startsWith('The series list did not load completely'));
    const savedVodCount = !replaceAll && vodPartial ? (await localDb.getVod()).filter((v) => v.sourceId === source.id).length : 0;
    const savedSeriesCount = !replaceAll && seriesPartial ? (await localDb.getSeries()).filter((s) => s.sourceId === source.id).length : 0;
    const movies = savedVodCount > synced.vod.length ? savedVodCount : await storeVod(source.id, synced.vod, replaceAll, warnings);
    const shows = savedSeriesCount > synced.series.length ? savedSeriesCount : await storeSeries(source.id, synced.series, replaceAll, warnings);
    if (savedVodCount > synced.vod.length) warnings.push(`Kept the ${savedVodCount} movies saved earlier because this refresh was incomplete.`);
    if (savedSeriesCount > synced.series.length) warnings.push(`Kept the ${savedSeriesCount} series saved earlier because this refresh was incomplete.`);

    // Provider guide (xmltv.php). A failure here must not fail the whole sync.
    let xtreamEpgCount = 0;
    try {
      const xml = await fetchXtreamXmltv({
        portalUrl: source.url,
        username: source.username,
        password,
      });
      const epgParsed = parseXmltv(xml, source.id);
      await localDb.replaceSourceEpg(source.id, epgParsed.programs);
      xtreamEpgCount = epgParsed.programs.length;
    } catch (err) {
      warnings.push(`Provider guide was skipped: ${err instanceof Error ? err.message : 'unknown error'}`);
    }

    const updated: MediaSource = {
      ...source,
      lastSyncedAt: Date.now(),
      status: { state: 'connected', message: `Active (${synced.serverInfo.status})`, checkedAt: Date.now(), partial: isPartial(warnings) },
      itemCounts: {
        live,
        vod: movies,
        series: shows,
        epg: xtreamEpgCount,
      },
    };
    await localDb.saveSource(updated);
    return { source: updated, warnings };
  }

  if (source.type === 'stalker') {
    if (!source.url || !source.macAddress) {
      throw new Error('Stalker source requires portal URL and MAC address.');
    }
    const synced = await syncStalkerSource(source.id, await stalkerConfig(source), async (channels) => {
      await storeChannels(source.id, channels, replaceAll, []);
      globalThis.window?.dispatchEvent(new Event('tvmate:catalog'));
    }, async (part) => {
      await localDb.addItems('vod', part.vod);
      globalThis.window?.dispatchEvent(new Event('tvmate:catalog'));
    });
    warnings.push(...synced.warnings);
    const live = await storeChannels(source.id, synced.channels, replaceAll, warnings);
    const vodPartial = synced.warnings.some((w) => w.startsWith('The movie list did not load completely') || w.startsWith('Movies did not load completely'));
    const seriesPartial = synced.warnings.some((w) => w.startsWith('The series list did not load completely'));
    const savedVodCount = !replaceAll && vodPartial ? (await localDb.getVod()).filter((v) => v.sourceId === source.id).length : 0;
    const savedSeriesCount = !replaceAll && seriesPartial ? (await localDb.getSeries()).filter((s) => s.sourceId === source.id).length : 0;
    const movies = savedVodCount > 0 ? savedVodCount : await storeVod(source.id, synced.vod, replaceAll, warnings);
    const shows = savedSeriesCount > 0 ? savedSeriesCount : await storeSeries(source.id, synced.series, replaceAll, warnings);
    if (savedVodCount > 0) warnings.push(`Kept the ${savedVodCount} movies saved earlier because this refresh was incomplete.`);
    if (savedSeriesCount > 0) warnings.push(`Kept the ${savedSeriesCount} series saved earlier because this refresh was incomplete.`);
    if (!live && !movies && !shows) {
      throw new Error('The portal signed in but listed no channels or movies. Check that this MAC address is active with your provider.');
    }

    const updated: MediaSource = {
      ...source,
      lastSyncedAt: Date.now(),
      status: { state: 'connected', message: 'Stalker portal synced', checkedAt: Date.now(), partial: isPartial(warnings) },
      itemCounts: { live, vod: movies, series: shows, epg: 0 },
    };
    await localDb.saveSource(updated);
    return { source: updated, warnings };
  }

  const updated: MediaSource = {
    ...source,
    lastSyncedAt: Date.now(),
    status: { state: 'connected', message: 'Ready', checkedAt: Date.now() },
  };
  await localDb.saveSource(updated);
  return { source: updated, warnings };
}

/** Searches Stalker portals themselves and keeps anything new. Returns how many titles were added. */
export async function searchPortals(sources: MediaSource[], query: string, known: Set<string>): Promise<number> {
  let added = 0;
  for (const source of sources.filter((s) => s.type === 'stalker' && s.url && s.macAddress)) {
    try {
      const found = await searchStalkerLibrary(await stalkerConfig(source), source.id, query);
      const vod = found.vod.filter((v) => !known.has(v.id));
      const series = found.series.filter((v) => !known.has(v.id));
      await localDb.addItems('vod', vod);
      await localDb.addItems('series', series);
      added += vod.length + series.length;
    } catch {
      // A portal that cannot search leaves the saved library results as they are.
    }
  }
  if (added) globalThis.window?.dispatchEvent(new Event('tvmate:catalog'));
  return added;
}
