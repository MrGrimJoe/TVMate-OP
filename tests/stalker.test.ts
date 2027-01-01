import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearStalkerSessions,
  cmdNeedsCreateLink,
  isStalkerPlaceholder,
  cmdFromPlaceholder,
  normalizeStalkerEndpoint,
  resolveStalkerStream,
  searchStalkerLibrary,
  syncStalkerSource,
  testStalkerConnection,
  urlFromCmd,
} from '../src/adapters/stalkerAdapter';

const MAC = '00:1A:79:AB:CD:EF';
const PORTAL = 'https://portal.example/c/';

interface Call {
  action: string;
  type: string;
  auth: string | null;
  cmd?: string;
}

function installPortal(opts: { token?: string; channels?: unknown[]; link?: string } = {}) {
  const calls: Call[] = [];
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    const headers = new Headers(init?.headers);
    const q = u.searchParams;
    calls.push({ action: q.get('action') ?? '', type: q.get('type') ?? '', auth: headers.get('authorization'), cmd: q.get('cmd') ?? undefined });
    const json = (js: unknown) => new Response(JSON.stringify({ js }), { status: 200 });
    switch (`${q.get('type')}/${q.get('action')}`) {
      case 'stb/handshake':
        return json(opts.token === '' ? {} : { token: opts.token ?? 'TOK123' });
      case 'stb/get_profile':
        return json({ name: 'Living room' });
      case 'itv/get_genres':
        return json([{ id: '1', title: 'News' }, { id: '2', title: 'Sport' }]);
      case 'itv/get_all_channels':
        return json({
          data:
            opts.channels ?? [
              { id: '10', number: '1', name: 'Direct One', cmd: 'ffmpeg http://cdn.example/live/one.m3u8', tv_genre_id: '1', logo: 'https://img.example/1.png' },
              { id: '11', number: '2', name: 'Handle Two', cmd: 'ffrt http://localhost/ch/4411', tv_genre_id: '2' },
              { id: '12', name: 'Broken', cmd: '' },
            ],
        });
      case 'itv/create_link':
        return json({ cmd: opts.link ?? 'ffmpeg http://edge7.example/stream/abc.ts?play_token=zzz' });
      default:
        return new Response('{}', { status: 404 });
    }
  });
  vi.stubGlobal('fetch', impl);
  return { calls, impl };
}

beforeEach(() => clearStalkerSessions());
afterEach(() => vi.unstubAllGlobals());

describe('command helpers', () => {
  it('extracts the address and decides when create_link is needed', () => {
    expect(urlFromCmd('ffmpeg http://h.example/a.ts')).toBe('http://h.example/a.ts');
    expect(urlFromCmd('nonsense')).toBeUndefined();
    expect(cmdNeedsCreateLink('ffmpeg http://cdn.example/live/one.m3u8')).toBe(false);
    expect(cmdNeedsCreateLink('ffrt http://localhost/ch/4411')).toBe(true);
    expect(cmdNeedsCreateLink('ffmpeg http://cdn.example/ch/77')).toBe(true);
    expect(cmdNeedsCreateLink('rtp://x')).toBe(true);
  });

  it('normalises the portal address', () => {
    expect(normalizeStalkerEndpoint('https://p.example/c/')).toBe('https://p.example/c/portal.php');
    expect(normalizeStalkerEndpoint('https://p.example/stalker_portal/server/load.php')).toBe('https://p.example/stalker_portal/server/load.php');
  });
});

describe('testStalkerConnection', () => {
  it('rejects a malformed MAC without any request', async () => {
    const { impl } = installPortal();
    const r = await testStalkerConnection({ portalUrl: PORTAL, macAddress: 'nope' });
    expect(r.ok).toBe(false);
    expect(impl).not.toHaveBeenCalled();
  });

  it('runs handshake then get_profile, sending the token as a bearer', async () => {
    const { calls } = installPortal();
    const r = await testStalkerConnection({ portalUrl: PORTAL, macAddress: MAC });
    expect(r.ok).toBe(true);
    expect(calls.map((c) => `${c.type}/${c.action}`)).toEqual(['stb/handshake', 'stb/get_profile']);
    expect(calls[0].auth).toBeNull();
    expect(calls[1].auth).toBe('Bearer TOK123');
  });

  it('explains a missing token', async () => {
    installPortal({ token: '' });
    const r = await testStalkerConnection({ portalUrl: PORTAL, macAddress: MAC });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/registered/);
  });

  it('reports mixed content before sending anything', async () => {
    const { impl } = installPortal();
    const r = await testStalkerConnection({ portalUrl: 'http://portal.example/c/', macAddress: MAC });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/http:\/\//);
    expect(impl).not.toHaveBeenCalled();
  });

  it('explains the Cookie limitation when the browser blocks the request', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const r = await testStalkerConnection({ portalUrl: PORTAL, macAddress: MAC });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Cookie/);
    expect(r.message).toMatch(/gateway/);
  });
});

describe('syncStalkerSource', () => {
  it('maps genres, keeps direct addresses and turns handles into placeholders', async () => {
    installPortal();
    const out = await syncStalkerSource('src1', { portalUrl: PORTAL, macAddress: MAC });
    expect(out.channels).toHaveLength(2); // the empty command is dropped
    const [direct, handle] = out.channels;
    expect(direct.group).toBe('News');
    expect(direct.streamUrl).toBe('http://cdn.example/live/one.m3u8');
    expect(direct.formatHint).toBe('hls');
    expect(direct.logo).toBe('https://img.example/1.png');
    expect(handle.group).toBe('Sport');
    expect(isStalkerPlaceholder(handle.streamUrl)).toBe(true);
    expect(cmdFromPlaceholder(handle.streamUrl)).toBe('ffrt http://localhost/ch/4411');
  });

  it('reuses the session token for later calls', async () => {
    const { calls } = installPortal();
    await syncStalkerSource('s', { portalUrl: PORTAL, macAddress: MAC });
    await resolveStalkerStream({ portalUrl: PORTAL, macAddress: MAC }, 'ffrt http://localhost/ch/4411');
    expect(calls.filter((c) => c.action === 'handshake')).toHaveLength(1);
  });
});

describe('resolveStalkerStream', () => {
  it('returns the real address from create_link', async () => {
    const { calls } = installPortal();
    const url = await resolveStalkerStream({ portalUrl: PORTAL, macAddress: MAC }, 'ffrt http://localhost/ch/4411');
    expect(url).toBe('http://edge7.example/stream/abc.ts?play_token=zzz');
    expect(calls.at(-1)).toMatchObject({ action: 'create_link', cmd: 'ffrt http://localhost/ch/4411' });
  });

  it('fails clearly when the portal gives nothing playable', async () => {
    installPortal({ link: 'garbage' });
    await expect(resolveStalkerStream({ portalUrl: PORTAL, macAddress: MAC }, 'ffrt http://localhost/ch/1')).rejects.toThrow(/stream address/);
  });
});

describe('Stalker portal search', () => {
  it('asks the portal and keeps only titles that match', async () => {
    const { impl } = installPortal();
    const base = impl.getMockImplementation()!;
    impl.mockImplementation(async (input, init) => {
      const q = new URL(String(input)).searchParams;
      if (q.get('action') !== 'get_ordered_list') return base(input, init);
      const data = q.get('type') === 'vod' ? [{ id: 5, name: 'Heat', cmd: 'x', censored: 1 }, { id: 6, name: 'Other', cmd: 'y' }] : [];
      return new Response(JSON.stringify({ js: { data, total_items: data.length } }));
    });
    const found = await searchStalkerLibrary({ portalUrl: PORTAL, macAddress: MAC }, 'src', 'hea');
    expect(found.vod.map((v) => [v.title, v.adult])).toEqual([['Heat', true]]);
  });
});
