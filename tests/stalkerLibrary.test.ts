import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearStalkerSessions, fetchStalkerSeasons, resolveStalkerStream, syncStalkerSource } from '../src/adapters/stalkerAdapter';

const config = { portalUrl: 'https://portal.test/portal.php', macAddress: '00:1A:79:00:00:01' };

function portal(asked: URL[]) {
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input);
    asked.push(url);
    const q = Object.fromEntries(url.searchParams);
    let js: unknown = {};
    if (q.action === 'handshake') js = { token: 't' };
    else if (q.action === 'get_all_channels') js = { data: [] };
    else if (q.action === 'create_link') js = { cmd: 'ffmpeg https://cdn.test/a.mkv' };
    else if (q.movie_id) js = { data: [{ name: 'Season 2', cmd: 'abc==', series: [1, 2] }] };
    else if (q.action === 'get_ordered_list' && q.type !== 'itv') {
      // Page 2 of the movies always fails; page 3 must still arrive.
      if (q.type === 'vod' && q.p === '2') return new Response('nope', { status: 500 });
      js = { total_items: q.type === 'vod' ? 3 : 1, max_page_items: 1, data: [{ id: q.p, name: `${q.type} ${q.p}`, cmd: '/m.mpg', screenshot_uri: '/shots/1.jpg' }] };
    }
    return new Response(JSON.stringify({ js }));
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  clearStalkerSessions();
});

describe('Stalker library', () => {
  it('loads series, keeps movies past a failed page and completes poster addresses', async () => {
    portal([]);
    const out = await syncStalkerSource('s', config);
    expect(out.vod.map((v) => v.title)).toEqual(['vod 1', 'vod 3']);
    expect(out.vod[0].poster).toBe('https://portal.test/shots/1.jpg');
    expect(out.series).toHaveLength(1);
    expect(out.warnings.join()).toMatch(/did not load completely/);
  }, 30_000);

  it('asks for an episode by season command and number', async () => {
    const asked: URL[] = [];
    portal(asked);
    const [season] = await fetchStalkerSeasons(config, 's_stk_series_9');
    const stored = season.episodes[1].streamUrl.replace('tvmate-stalker://vod:', 'vod:').split('|');
    await resolveStalkerStream(config, `vod:${decodeURIComponent(stored[0].slice(4))}\n${stored[1]}`);
    const link = asked.find((u) => u.searchParams.get('action') === 'create_link')!;
    expect(link.searchParams.get('cmd')).toBe('abc==');
    expect(link.searchParams.get('series')).toBe('2');
  });
});

describe('Stalker playback address', () => {
  it('carries no header suffix in a plain browser', async () => {
    portal([]);
    expect(await resolveStalkerStream(config, 'vod:x')).toBe('https://cdn.test/a.mkv');
  });
});
