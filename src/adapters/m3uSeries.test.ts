import { describe, expect, it } from 'vitest';
import type { VodItem } from '../types/media';
import { splitSeries } from './m3uSeries';

const item = (title: string) => ({ id: title, sourceId: 's', title, streamUrl: 'http://h/a.mp4', category: 'x', addedAt: 0 }) as VodItem;

describe('splitSeries', () => {
  it('groups episodes in order and leaves movies alone', () => {
    const { movies, series } = splitSeries([item('Demo Show S01 E02'), item('demo show - s1e1'), item('Se7en (1995)')], 's');
    expect(movies.map((m) => m.title)).toEqual(['Se7en (1995)']);
    expect(series).toHaveLength(1);
    expect(series[0].seasons[0].episodes.map((e) => e.episodeNumber)).toEqual([1, 2]);
  });
});
