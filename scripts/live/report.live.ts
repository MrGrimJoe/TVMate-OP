/**
 * Live check against real servers, using the app's own adapters. Accounts come from TVMATE_SOURCES
 * (one or more portal links followed by a MAC, or a get.php link). The report is redacted.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import * as stalker from '../../src/adapters/stalkerAdapter';
import * as xtream from '../../src/adapters/xtreamAdapter';
import { readAccount, type PastedAccount } from '../../src/links/account';
import { detectLink } from '../../src/links/detect';
import { sniffFormat } from '../../src/platform/sniff';

// Behave like the Android and desktop apps, which can send cookies.
vi.mock('../../src/platform/host', async (load) => ({ ...(await load<object>()), hasNativeFetch: () => true }));

const secrets = new Set<string>();
const hide = (value: string) => {
  let out = value;
  for (const s of secrets) for (const v of [s, encodeURIComponent(s)]) out = out.replace(new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '***');
  return out.replace(/(token|play_token)=[^&\s"]+/gi, '$1=***');
};

interface Step { source: string; step: string; ok: boolean; ms: number; detail: string; requests: string[] }
const steps: Step[] = [];
let requests: string[] = [];

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  const headers = new Headers(init?.headers);
  if (!headers.has('user-agent')) headers.set('user-agent', 'VLC/3.0.20 LibVLC/3.0.20');
  const at = Date.now();
  try {
    const res = await realFetch(input, { ...init, headers });
    const type = res.headers.get('content-type') ?? 'no type';
    let note = '';
    // Only replies that are not data are quoted: data can repeat the account back.
    if (!res.ok || /html|text\/plain/.test(type)) {
      const body = (await res.clone().text()).trim();
      if (!/^[{[]/.test(body)) note = ` body: ${body.replace(/\s+/g, ' ').slice(0, 160)}`;
    }
    requests.push(hide(`${res.status} ${type} ${Date.now() - at}ms ${url}${note}`));
    return res;
  } catch (err) {
    const cause = (err as { cause?: { code?: string; message?: string } }).cause;
    requests.push(hide(`FAILED ${cause?.code ?? cause?.message ?? (err as Error).name} ${Date.now() - at}ms ${url}`));
    throw err;
  }
};

async function step<T>(source: string, name: string, run: () => Promise<[T, string]>): Promise<T | undefined> {
  requests = [];
  const at = Date.now();
  let value: T | undefined;
  let detail: string;
  let ok = true;
  try {
    [value, detail] = await run();
  } catch (err) {
    ok = false;
    detail = (err as Error).message;
  }
  steps.push({ source, step: name, ok, ms: Date.now() - at, detail: hide(detail), requests: requests.slice(0, 30) });
  return value;
}

/** Reads the start of a stream and says what it is. */
async function peek(url: string, agent: string): Promise<[void, string]> {
  const res = await fetch(url, { headers: { 'User-Agent': agent }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok || !res.body) throw new Error(`Stream answered ${res.status}`);
  const reader = res.body.getReader();
  const { value } = await reader.read();
  await reader.cancel();
  const found = value && sniffFormat(value);
  if (!found) throw new Error('Stream sent nothing playable');
  return [undefined, `${found}, ${value.length} bytes`];
}

const AGENTS = { VLC: 'VLC/3.0.20 LibVLC/3.0.20', MAG: 'Mozilla/5.0 (QtEmbedded; U; Linux; C) MAG200 stbapp ver: 2 rev: 250' };

function accounts(text: string): PastedAccount[] {
  const found: PastedAccount[] = [];
  let urls: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const url = /https?:\/\/\S+/.exec(line)?.[0];
    if (url?.includes('username=')) found.push(readAccount(url)!);
    else if (url) urls.push(url);
    else if (/([0-9a-f]{2}:){5}[0-9a-f]{2}/i.test(line)) {
      for (const u of urls) found.push(readAccount(`${u}\n${line}`)!);
      urls = [];
    }
  }
  return found.filter(Boolean);
}

async function runStalker(name: string, a: Extract<PastedAccount, { type: 'stalker' }>) {
  const config = { portalUrl: a.url, macAddress: a.mac };
  for (const endpoint of stalker.stalkerEndpointCandidates(a.url)) {
    await step(name, `path ${new URL(endpoint).pathname}`, async () => {
      stalker.clearStalkerSessions();
      const r = await stalker.testStalkerConnection({ ...config, portalUrl: endpoint });
      if (!r.ok) throw new Error(r.message);
      return [undefined, r.message];
    });
  }
  stalker.clearStalkerSessions();
  const synced = await step(name, 'load channels and movies', async () => {
    const r = await stalker.syncStalkerSource('live', config);
    if (!r.channels.length) throw new Error('No channels came back');
    return [r, `${r.channels.length} channels, ${r.vod.length} movies. ${r.warnings.join(' ')}`];
  });
  const first = synced?.channels[0];
  if (!first) return;
  const url = await step(name, 'get stream address', async () => {
    const u = stalker.isStalkerPlaceholder(first.streamUrl)
      ? await stalker.resolveStalkerStream(config, stalker.cmdFromPlaceholder(first.streamUrl))
      : first.streamUrl;
    return [u, u];
  });
  if (url) for (const [label, agent] of Object.entries(AGENTS)) await step(name, `play as ${label}`, () => peek(url, agent));
}

async function runXtream(name: string, a: Extract<PastedAccount, { type: 'xtream' }>) {
  const config = { portalUrl: a.url, username: a.username, password: a.password };
  const synced = await step(name, 'sign in and load', async () => {
    const r = await xtream.syncXtreamSource('live', config);
    return [r, `${r.channels.length} channels. ${r.warnings.join(' ')}`];
  });
  const first = synced?.channels[0];
  if (first) await step(name, 'play first channel', () => peek(xtream.fillXtreamCredentials(first.streamUrl, a.username, a.password), AGENTS.VLC));
}

/** The open iptv-org list is real-world input for link detection. */
async function runCorpus() {
  await step('iptv-org', 'detect public links', async () => {
    const text = await (await fetch('https://raw.githubusercontent.com/iptv-org/iptv/master/streams/pk.m3u')).text();
    const urls = text.split(/\r?\n/).filter((l) => /^(https?|rtmp|rtsp):/i.test(l));
    const unknown = urls.filter((u) => detectLink(u, { pageProtocol: 'http:' }).action === 'choose');
    if (!urls.length) throw new Error('No links in the list');
    return [undefined, `${urls.length - unknown.length} of ${urls.length} identified from the address alone. Not identified: ${unknown.slice(0, 10).join(' ') || 'none'}`];
  });
}

it('writes a live report', async () => {
  const list = accounts(process.env.TVMATE_SOURCES ?? '');
  for (const a of list) {
    if (a.type === 'stalker') secrets.add(a.mac);
    else secrets.add(a.username).add(a.password);
  }
  await runCorpus();
  for (const [i, a] of list.entries()) {
    const name = `${i + 1}. ${a.type} ${new URL(a.url).host}`;
    if (a.type === 'stalker') await runStalker(name, a);
    else await runXtream(name, a);
  }

  const summary = ['# Live report', '', `Accounts tested: ${list.length}`, '', '| Source | Step | Result | Time | Detail |', '| --- | --- | --- | --- | --- |',
    ...steps.map((s) => `| ${s.source} | ${s.step} | ${s.ok ? 'PASS' : 'FAIL'} | ${s.ms} ms | ${s.detail.replace(/\|/g, '/').replace(/\s+/g, ' ')} |`)].join('\n');
  const why = steps.filter((s) => !s.ok).map((s) => `## ${s.source}: ${s.step}\n\n${s.detail}\n\n\`\`\`\n${s.requests.join('\n') || 'no request was sent'}\n\`\`\``).join('\n\n');
  mkdirSync('live-report', { recursive: true });
  writeFileSync('live-report/report.md', `${summary}\n\n# Why steps failed\n\n${why || 'Nothing failed.'}\n`);
  writeFileSync('live-report/report.json', JSON.stringify(steps, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  expect(steps.length).toBeGreaterThan(0);
});
