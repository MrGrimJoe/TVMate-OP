import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshSourceData } from '../src/adapters/sourceRegistry';
import { localDb } from '../src/db/indexedDb';
import type { MediaSource } from '../src/types/media';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const source = { id: 's', name: 'P', type: 'm3u', enabled: true, url: 'https://p.example/list.m3u' } as MediaSource;
const playlist = '#EXTM3U\n#EXTINF:-1,News\nhttps://p.example/news.m3u8\n';

function setup() {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(playlist)));
  vi.spyOn(localDb, 'getVod').mockResolvedValue([{ sourceId: 's' }] as never);
  vi.spyOn(localDb, 'getSeries').mockResolvedValue([]);
  vi.spyOn(localDb, 'replaceSourceChannels').mockResolvedValue();
  vi.spyOn(localDb, 'replaceSourceSeries').mockResolvedValue();
  vi.spyOn(localDb, 'saveSource').mockResolvedValue();
  return vi.spyOn(localDb, 'replaceSourceVod').mockResolvedValue();
}

describe('empty refresh', () => {
  it('keeps saved movies and says so', async () => {
    const replace = setup();
    const out = await refreshSourceData(source);
    expect(replace).not.toHaveBeenCalled();
    expect(out.source.itemCounts?.vod).toBe(1);
    expect(out.warnings.join(' ')).toContain('sent no movies');
  });

  it('clears them when the source was pointed somewhere else', async () => {
    const replace = setup();
    await refreshSourceData(source, { replaceAll: true });
    expect(replace).toHaveBeenCalledWith('s', []);
  });
});
