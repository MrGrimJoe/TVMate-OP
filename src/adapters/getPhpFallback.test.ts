import { afterEach, describe, expect, it, vi } from 'vitest';

const saved: Record<string, any> = {};
vi.mock('../db/indexedDb', () => ({
  localDb: {
    replaceSourceChannels: vi.fn(async (_: string, v: unknown) => void (saved.channels = v)),
    replaceSourceVod: vi.fn(),
    replaceSourceSeries: vi.fn(),
    replaceSourceEpg: vi.fn(),
    saveSource: vi.fn(),
  },
}));

afterEach(() => vi.unstubAllGlobals());

describe('refused get.php playlist', () => {
  it('loads the same login through the Xtream API', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = String(input);
      if (url.includes('get.php') || url.includes('xmltv.php')) return new Response('', { status: 404 });
      if (url.includes('action=get_live_streams')) return Response.json([{ stream_id: 7, name: 'One' }]);
      if (url.includes('action=')) return Response.json([]);
      return Response.json({ user_info: { auth: 1, status: 'Active' }, server_info: {} });
    }));
    const { refreshSourceData } = await import('./sourceRegistry');
    const out = await refreshSourceData({ id: 's', name: 'Home', type: 'm3u', url: 'https://p.example/get.php?username=u&password=p' } as never);
    expect(out.source.itemCounts?.live).toBe(1);
    expect(saved.channels[0].streamUrl).toBe('https://p.example/live/u/p/7.m3u8');
  });
});
