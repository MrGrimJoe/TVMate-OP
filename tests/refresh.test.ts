import { afterEach, describe, expect, it, vi } from 'vitest';
import { dueSources, PARTIAL_AFTER_MS, REFRESH_AFTER_MS } from '../src/adapters/autoRefresh';
import { parseM3uPlaylist } from '../src/adapters/m3uAdapter';
import { clearStalkerSessions, cmdFromPlaceholder, resolveStalkerStream, syncStalkerSource } from '../src/adapters/stalkerAdapter';
import { syncXtreamSource, testXtreamConnection } from '../src/adapters/xtreamAdapter';
import { parsePortalJson } from '../src/net/portalJson';
import type { MediaSource } from '../src/types/media';

afterEach(() => {
  vi.unstubAllGlobals();
  clearStalkerSessions();
});

const cfg = { portalUrl: 'https://p.example', username: 'u', password: 'p' };

function xtream(vodFailures: number) {
  let failed = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const action = new URL(String(input)).searchParams.get('action');
    if (!action) return new Response(JSON.stringify({ user_info: { auth: 1, status: 'Active' } }));
    if (action === 'get_vod_streams') {
      if (failed++ < vodFailures) return new Response('busy', { status: 503 });
      return new Response(JSON.stringify([{ stream_id: 1, name: 'Film' }]));
    }
    return new Response('[]');
  }));
}

describe('movie lists', () => {
  it('asks again when the first movie request fails', async () => {
    xtream(1);
    const out = await syncXtreamSource('x', cfg);
    expect(out.vod).toHaveLength(1);
    expect(out.warnings).toHaveLength(0);
  });

  it('says so when movies still do not load', async () => {
    xtream(99);
    const out = await syncXtreamSource('x', cfg);
    expect(out.vod).toHaveLength(0);
    expect(out.warnings.join(' ')).toContain('VOD streams did not load');
  }, 20_000);

  it('files /movie/ addresses as movies even without an extension', () => {
    const out = parseM3uPlaylist('#EXTM3U\n#EXTINF:-1,Film\nhttp://p.example/movie/u/p/42\n', 's');
    expect(out.vod).toHaveLength(1);
    expect(out.channels).toHaveLength(0);
  });

  it('loads every page of Stalker movies and resolves them as vod', async () => {
    const links: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const q = new URL(String(input)).searchParams;
      const json = (js: unknown) => new Response(JSON.stringify({ js }));
      const key = `${q.get('type')}/${q.get('action')}`;
      if (key === 'stb/handshake') return json({ token: 't' });
      if (key === 'vod/get_ordered_list') {
        const p = Number(q.get('p'));
        return json({ total_items: 6, max_page_items: 1, data: [{ id: p, name: `Film ${p}`, cmd: `abc:${p}==` }] });
      }
      if (key.endsWith('/create_link')) {
        links.push(`${q.get('type')} ${q.get('cmd')}`);
        return json({ cmd: 'ffmpeg http://edge.example/f.mkv' });
      }
      return json({});
    }));
    const config = { portalUrl: 'https://portal.example/c/', macAddress: '00:1A:79:AB:CD:EF' };
    const out = await syncStalkerSource('s', config);
    expect(out.vod).toHaveLength(6);
    await resolveStalkerStream(config, cmdFromPlaceholder(out.vod[0].streamUrl));
    expect(links).toEqual(['vod abc:1==']);
  });
});

describe('panel replies', () => {
  it('reads JSON behind a PHP warning but not a web page', () => {
    expect(parsePortalJson('\uFEFF<br />\n<b>Warning</b>: x in y<br />\n{"js":1}')).toEqual({ js: 1 });
    expect(() => parsePortalJson('<html><script>var a={"b":1}</script></html>')).toThrow();
  });

  it('accepts a playlist or portal-page address as the Xtream server', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return new Response(JSON.stringify({ user_info: { auth: 1 } }));
    }));
    await testXtreamConnection({ ...cfg, portalUrl: 'https://p.example/get.php?username=u&password=p' });
    await testXtreamConnection({ ...cfg, portalUrl: 'https://p.example/c/' });
    expect(asked.map((a) => new URL(a).pathname)).toEqual(['/player_api.php', '/player_api.php']);
  });

  it('says what came back when it is not data', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html><title>Access denied</title></html>')));
    await expect(testXtreamConnection(cfg)).rejects.toThrow('Access denied');
  });
});

describe('automatic refresh', () => {
  it('asks again soon after a partial load', () => {
    const now = REFRESH_AFTER_MS * 10;
    const s = { id: 'a', type: 'm3u', url: 'u', enabled: true, lastSyncedAt: now - PARTIAL_AFTER_MS } as MediaSource;
    expect(dueSources([s], new Map(), now)).toHaveLength(0);
    expect(dueSources([{ ...s, status: { state: 'connected', message: '', partial: true } }], new Map(), now)).toHaveLength(1);
  });

  const source = (patch: Partial<MediaSource>) =>
    ({ id: 'a', type: 'm3u', url: 'https://p.example/l.m3u', enabled: true, lastSyncedAt: 0, ...patch }) as MediaSource;

  it('picks only old, enabled, remote sources that have not just been tried', () => {
    const now = REFRESH_AFTER_MS * 10;
    const due = (s: MediaSource, tried = new Map<string, number>()) => dueSources([s], tried, now).length;
    expect(due(source({}))).toBe(1);
    expect(due(source({ lastSyncedAt: now - 1000 }))).toBe(0);
    expect(due(source({ enabled: false }))).toBe(0);
    expect(due(source({ url: undefined }))).toBe(0);
    expect(due(source({}), new Map([['a', now - 1000]]))).toBe(0);
  });
});
