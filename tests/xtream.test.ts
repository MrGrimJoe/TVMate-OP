import { afterEach, describe, expect, it, vi } from 'vitest';
import { NetworkProblem } from '../src/net/diagnose';
import { syncXtreamSource, testXtreamConnection, XT_PASS_TOKEN, XT_USER_TOKEN } from '../src/adapters/xtreamAdapter';

afterEach(() => vi.unstubAllGlobals());

const cfg = { portalUrl: 'https://p.example:8443', username: 'bob', password: 'p@ss word' };

function portal(routes: Record<string, unknown>, status = 200) {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      const action = new URL(url).searchParams.get('action') ?? 'auth';
      const body = routes[action];
      return new Response(body === undefined ? '[]' : JSON.stringify(body), { status });
    })
  );
  return urls;
}

describe('Xtream adapter', () => {
  it('encodes credentials into the request', async () => {
    const urls = portal({ auth: { user_info: { auth: 1, status: 'Active' } } });
    const r = await testXtreamConnection(cfg);
    expect(r.ok).toBe(true);
    expect(urls[0]).toContain('username=bob');
    expect(urls[0]).toContain('password=p%40ss%20word');
  });

  it('turns a rejected login into a plain message rather than throwing', async () => {
    portal({ auth: { user_info: { auth: 0 } } });
    const r = await testXtreamConnection(cfg);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/username and password/);
  });

  it('blocks http portals on an https page before any request', async () => {
    const urls = portal({});
    await expect(testXtreamConnection({ ...cfg, portalUrl: 'http://p.example:8080' })).rejects.toMatchObject({ code: 'mixed_content' });
    expect(urls).toHaveLength(0);
  });

  it('classifies HTTP errors and non-JSON bodies', async () => {
    portal({}, 503);
    await expect(testXtreamConnection(cfg)).rejects.toMatchObject({ code: 'http_status', httpStatus: 503 });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>nope</html>', { status: 200 })));
    await expect(testXtreamConnection(cfg)).rejects.toMatchObject({ code: 'not_json' });
  });

  it('syncs channels with placeholders instead of credentials, preferring HLS', async () => {
    portal({
      auth: { user_info: { auth: 1, status: 'Active' } },
      get_live_categories: [{ category_id: '1', category_name: 'News' }],
      get_live_streams: [{ stream_id: 77, name: 'World News', category_id: '1', num: 1, tv_archive: 1, tv_archive_duration: 3 }],
    });
    const out = await syncXtreamSource('x1', cfg);
    const ch = out.channels[0];
    expect(ch.streamUrl).toBe(`https://p.example:8443/live/${XT_USER_TOKEN}/${XT_PASS_TOKEN}/77.m3u8`);
    expect(ch.streamUrl).not.toContain('hunter');
    expect(ch.formatHint).toBe('hls');
    expect(ch.group).toBe('News');
    expect(ch.supportsCatchup).toBe(true);
  });

  it('uses .ts only when HLS output is switched off', async () => {
    portal({
      auth: { user_info: { auth: 1, status: 'Active' } },
      get_live_streams: [{ stream_id: 5, name: 'A', category_id: '1' }],
    });
    const out = await syncXtreamSource('x1', { ...cfg, preferHls: false });
    expect(out.channels[0].streamUrl.endsWith('/5.ts')).toBe(true);
  });

  it('exposes NetworkProblem for callers that want the code', () => {
    expect(new NetworkProblem('timeout', 'x').code).toBe('timeout');
  });
});
