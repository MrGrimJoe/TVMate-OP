import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearStalkerSessions, cmdFromPlaceholder, fetchStalkerSeasons, resolveStalkerStream, syncStalkerSource } from '../src/adapters/stalkerAdapter';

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

describe('Stalker portal without an "all" category', () => {
  it('lists movies category by category', async () => {
    vi.stubGlobal('fetch', async (input: string) => {
      const q = Object.fromEntries(new URL(input).searchParams);
      let js: unknown = {};
      if (q.action === 'handshake') js = { token: 't' };
      else if (q.action === 'get_all_channels') js = { data: [] };
      else if (q.type === 'itv') js = { data: [] };
      else if (q.action === 'get_categories') js = q.type === 'vod' ? [{ id: '*', title: 'All' }, { id: '3', title: 'Drama' }] : [];
      else js = q.type === 'vod' && q.category === '3' ? { total_items: 1, max_page_items: 14, data: [{ id: '1', name: 'Film', cmd: '/media/1.mpg' }] } : { total_items: 0, data: [] };
      return new Response(JSON.stringify({ js }));
    });
    const out = await syncStalkerSource('s', config);
    expect(out.vod.map((v) => [v.title, v.category])).toEqual([['Film', 'Drama']]);
  });
});

describe('Stalker playback address', () => {
  it('carries no header suffix in a plain browser', async () => {
    portal([]);
    expect(await resolveStalkerStream(config, 'vod:x')).toBe('https://cdn.test/a.mkv');
  });
});

/** A portal that keeps shows in the movie catalog and only links files by id. */
function folderPortal() {
  vi.stubGlobal('fetch', async (input: string) => {
    const q = Object.fromEntries(new URL(input).searchParams);
    let data: unknown[] = [];
    let js: unknown;
    if (q.action === 'handshake') js = { token: 't' };
    else if (q.action === 'get_profile') js = {};
    else if (q.action === 'create_link') {
      js = q.cmd.startsWith('/media/file_') ? { cmd: `ffmpeg https://cdn.test/${q.cmd.slice(7)}` } : { cmd: '', error: 'nothing_to_play' };
    } else {
      if (q.type === 'vod' && q.movie_id === '7') {
        if (q.season_id === '0' && q.episode_id === '0') data = [{ id: '70', is_season: true, season_number: '1', name: 'Season 1' }];
        else if (q.episode_id === '0') data = [{ id: '701', is_episode: true, series_number: '1', name: 'Pilot' }];
        else data = [{ id: '9001', is_file: true, cmd: 'http://store.test/v.m3u8' }];
      } else if (q.movie_id === '5') data = [{ id: '5001', video_id: '5', cmd: '' }];
      js = { data, total_items: data.length, max_page_items: 14 };
    }
    return new Response(JSON.stringify({ js }));
  });
}

describe('Stalker portals that file titles in folders', () => {
  it('opens a show from the movie catalog and plays an episode by file id', async () => {
    folderPortal();
    const [season] = await fetchStalkerSeasons(config, 's_stk_series_vod-7');
    expect(season.episodes[0].title).toBe('Pilot');
    expect(await resolveStalkerStream(config, cmdFromPlaceholder(season.episodes[0].streamUrl))).toBe('https://cdn.test/file_9001.mpg');
  });

  it('finds a show saved without the catalog marker', async () => {
    folderPortal();
    expect(await fetchStalkerSeasons(config, 's_stk_series_7')).toHaveLength(1);
  });

  it('falls back to the file when the movie command gives nothing', async () => {
    folderPortal();
    expect(await resolveStalkerStream(config, 'vod:http://store.test/x\n\n5')).toBe('https://cdn.test/file_5001.mpg');
    expect(await resolveStalkerStream(config, 'vod:/media/5.mpg')).toBe('https://cdn.test/file_5001.mpg');
  });
});
