import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadSubtitle, findSubtitles, searchTerms } from '../src/media/onlineSubtitles';
import type { PlaybackTarget } from '../src/types/media';

const movie = (title: string) => ({ id: '1', kind: 'vod', sourceId: 's', title, streamUrl: '', isLive: false }) as PlaybackTarget;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());

describe('online subtitles', () => {
  it('cleans playlist titles', () => {
    expect(searchTerms(movie('EN| Heat (1995) 4K'))).toMatchObject({ query: 'Heat', year: '1995' });
    expect(searchTerms(movie('The.Matrix.1999.1080p'))).toMatchObject({ query: 'The Matrix', year: '1999' });
    expect(searchTerms(movie('1917'))).toMatchObject({ query: '1917', year: undefined });
    expect(searchTerms({ kind: 'episode', title: 'Dark — S2E3', seasonNumber: 2, episodeNumber: 3 }))
      .toMatchObject({ query: 'Dark', season: 2, episode: 3 });
  });

  it('lists results', async () => {
    const fetch = vi.fn(async (_url: string) => json({ data: [{ attributes: { language: 'en', release: 'Heat.BluRay', files: [{ file_id: 7 }] } }] }));
    vi.stubGlobal('fetch', fetch);
    expect(await findSubtitles(movie('Heat (1995)'))).toEqual([{ id: 7, name: 'Heat.BluRay', label: 'EN · Heat.BluRay' }]);
    expect(fetch.mock.calls[0][0]).toContain('?languages=ar%2Cen%2Chi%2Cur&query=heat&year=1995');
  });

  it('downloads a file and reports a used-up allowance', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.endsWith('/download') ? json({ link: 'https://dl.example/a.srt', remaining: 4 }) : new Response('1\n00:00:01,000 --> 00:00:02,000\nHi\n')));
    expect(await downloadSubtitle(7)).toMatchObject({ remaining: 4, text: expect.stringContaining('Hi') });
    vi.stubGlobal('fetch', vi.fn(async () => json({}, 406)));
    await expect(downloadSubtitle(7)).rejects.toThrow('No subtitle downloads left today.');
  });
});
