import { describe, expect, it } from 'vitest';
import { wrapText } from '../src/editor/draw';
import { clipLength, emptyProject, filterString, locate, makeClip, move, outputSize, placement, splitAt, totalLength, trim } from '../src/editor/timeline';

const video = (over: Partial<Parameters<typeof makeClip>[0]> = {}) =>
  makeClip({ sourceKey: 'g:a', kind: 'video', name: 'a', sourceDuration: 10, width: 1920, height: 1080, ...over });
const photo = () => video({ kind: 'image', sourceDuration: 0 });

describe('timeline', () => {
  it('measures clips after trim and speed', () => {
    const c = { ...video(), in: 2, out: 8, speed: 2 };
    expect(clipLength(c)).toBe(3);
    expect(totalLength([c, photo()])).toBe(7);
  });

  it('maps a moment of the result to a clip and a source moment', () => {
    const clips = [{ ...video(), in: 1, out: 5 }, { ...video(), speed: 2 }];
    expect(locate(clips, 1)).toMatchObject({ index: 0, sourceTime: 2 });
    expect(locate(clips, 5)).toMatchObject({ index: 1, sourceTime: 2, start: 4 });
    expect(locate(clips, 999)).toMatchObject({ index: 1, sourceTime: 10 });
    expect(locate([], 0)).toBeNull();
  });

  it('splits a clip without changing the total length', () => {
    const out = splitAt([video()], 4);
    expect(out.map((c) => [c.in, c.out])).toEqual([[0, 4], [4, 10]]);
    expect(out[0].id).not.toBe(out[1].id);
    expect(totalLength(splitAt([photo()], 1))).toBe(4);
  });

  it('refuses to split off a sliver', () => {
    const clips = [video()];
    expect(splitAt(clips, 0.05)).toBe(clips);
    expect(splitAt(clips, 9.95)).toBe(clips);
  });

  it('keeps trims inside the source and in order', () => {
    expect(trim(video(), 'in', -3).in).toBe(0);
    expect(trim(video(), 'out', 30).out).toBe(10);
    expect(trim({ ...video(), out: 5 }, 'in', 9).in).toBeCloseTo(4.8);
    expect(trim({ ...video(), in: 5 }, 'out', 1).out).toBeCloseTo(5.2);
  });

  it('reorders and ignores moves off either end', () => {
    const [a, b] = [video(), video()];
    expect(move([a, b], b.id, -1)).toEqual([b, a]);
    expect(move([a, b], a.id, -1)).toEqual([a, b]);
  });
});

describe('frame geometry', () => {
  const project = (over = {}) => ({ ...emptyProject(), clips: [video()], ...over });

  it('takes the size from the first clip with even numbers and a cap', () => {
    expect(outputSize(project())).toEqual({ width: 1920, height: 1080 });
    expect(outputSize(project({ clips: [video({ width: 3840, height: 2160 })] }))).toEqual({ width: 1920, height: 1080 });
    expect(outputSize(project({ clips: [{ ...video(), rotate: 90 }] }))).toEqual({ width: 1080, height: 1920 });
    expect(outputSize(project({ aspect: '1:1' }))).toEqual({ width: 1920, height: 1920 });
    expect(outputSize(project({ aspect: '9:16' }))).toEqual({ width: 1080, height: 1920 });
    const odd = outputSize(project({ clips: [video({ width: 853, height: 479 })] }));
    expect(odd.width % 2).toBe(0);
    expect(odd.height % 2).toBe(0);
  });

  it('fits or fills, allowing for rotation', () => {
    expect(placement(1920, 1080, 0, 1080, 1080, 'fit')).toEqual({ width: 1080, height: 607.5 });
    expect(placement(1920, 1080, 0, 1080, 1080, 'fill').height).toBe(1080);
    expect(placement(1920, 1080, 90, 1080, 1920, 'fit')).toEqual({ width: 1920, height: 1080 });
  });

  it('adds no filter when colour is untouched', () => {
    expect(filterString(emptyProject().look)).toBe('none');
    expect(filterString({ brightness: 1.2, contrast: 1, saturation: 0 })).toBe('brightness(1.2) contrast(1) saturate(0)');
  });

  it('wraps captions, including a word wider than the frame', () => {
    const measure = (s: string) => s.length;
    expect(wrapText('one two three', 7, measure)).toEqual(['one two', 'three']);
    expect(wrapText('abcdefghij', 4, measure)).toEqual(['abcd', 'efgh', 'ij']);
  });
});
