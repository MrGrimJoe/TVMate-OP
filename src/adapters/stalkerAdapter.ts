import { assertNotMixedContent, explainFetchError, httpStatusProblem, NetworkProblem } from '../net/diagnose';
import { hasNativeFetch } from '../platform/host';
import { sanitizeText, sanitizeUrl } from '../security/cryptoVault';
import type { Channel } from '../types/media';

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
}

export interface StalkerSyncResult {
  channels: Channel[];
  token?: string;
  profileName?: string;
}

/** Stored in a channel's streamUrl until play time, when create_link turns it into a real address. */
export const STALKER_CMD_PREFIX = 'tvmate-stalker://';

const MAC_RE = /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/;
const STB_HEADERS = { 'X-User-Agent': 'Model: MAG250; Link: WiFi' } as const;
const TOKEN_TTL_MS = 10 * 60 * 1000;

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
  return decodeURIComponent(url.slice(STALKER_CMD_PREFIX.length));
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

/** A short, safe summary of a reply that was not portal data. */
function describeReply(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return 'empty reply';
  const title = /<title[^>]*>([^<]*)/i.exec(trimmed)?.[1];
  if (/^<|<html/i.test(trimmed)) return `web page${title?.trim() ? ` "${sanitizeText(title.trim(), 60)}"` : ''}`;
  return `text "${sanitizeText(trimmed, 60)}"`;
}

async function callRaw(
  endpoint: string,
  params: Record<string, string>,
  mac: string,
  token: string | undefined,
  label: string,
  timeoutMs = 30_000
): Promise<unknown> {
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
    headers['User-Agent'] = 'Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3';
    // Many portals answer only requests that look like they came from their own /c/ page.
    headers['X-User-Agent'] = 'Model: MAG250; Link: WiFi';
    headers.Referer = `${new URL(endpoint).origin}${new URL(endpoint).pathname.replace(/\/(server\/load|portal)\.php$/, '')}/c/`;
  }

  let res: Response;
  try {
    res = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(timeoutMs) });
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
    body = JSON.parse((text = await res.text()));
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
    throw new Error('The portal accepted the connection but issued no session token. Check that this MAC address is registered with your provider.');
  }

  const sn = (await sha256Hex(`sn:${mac}`)).slice(0, 13).toUpperCase();
  const deviceId = (await sha256Hex(`dev:${mac}`)).toUpperCase();
  await call(
    endpoint,
    {
      type: 'stb',
      action: 'get_profile',
      hd: '1',
      stb_type: 'MAG250',
      sn,
      device_id: deviceId,
      device_id2: deviceId,
      auth_second_step: '0',
      num_banks: '2',
      ver: 'ImageDescription: 0.2.18-r14-pub-250; PORTAL version: 5.5.0',
    },
    mac,
    token,
    'The portal profile'
  );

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

export async function syncStalkerSource(sourceId: string, config: StalkerConfig): Promise<StalkerSyncResult> {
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

  const payload = await call(endpoint, { type: 'itv', action: 'get_all_channels' }, mac, token, 'The channel list', 90_000);
  const rows: unknown[] = Array.isArray(payload.data) ? payload.data : [];

  const channels: Channel[] = [];
  rows.forEach((entry, idx) => {
    const row = asRecord(entry);
    const cmd = typeof row.cmd === 'string' ? row.cmd.trim() : '';
    if (!cmd) return;

    let streamUrl: string;
    let formatHint: Channel['formatHint'] = 'unknown';
    if (cmdNeedsCreateLink(cmd)) {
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
      group: genres.get(genreId) || (genreId ? `Genre ${sanitizeText(genreId, 40)}` : 'Stalker TV'),
      epgId: sanitizeText(typeof row.xmltv_id === 'string' ? row.xmltv_id : '', 120) || undefined,
    });
  });

  return { channels, token };
}

/** Asks the portal for the real, short-lived address behind a channel command. */
export async function resolveStalkerStream(config: StalkerConfig, cmd: string): Promise<string> {
  const mac = config.macAddress.trim();
  const { endpoint, token } = await connect(config);
  const link = await call(
    endpoint,
    { type: 'itv', action: 'create_link', cmd, forced_storage: 'undefined', disable_ip_check: '0' },
    mac,
    token,
    'The stream request'
  );
  const resolved = typeof link.cmd === 'string' ? urlFromCmd(link.cmd) : undefined;
  const checked = resolved ? sanitizeUrl(resolved) : null;
  if (!checked?.valid) {
    // A stale token is the usual cause; drop it so the next attempt starts a new session.
    sessions.delete(`${endpoint}|${config.macAddress.toLowerCase()}`);
    throw new Error('The portal did not return a stream address. The subscription may have expired or the MAC address may be in use on another device.');
  }
  return checked.url;
}
