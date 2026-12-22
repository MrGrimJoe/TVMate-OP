import { describe, expect, it } from 'vitest';
import { columnsForWidth, computeWindow } from '../src/components/ui/virtual';
import { sortByTitle, sortChannels } from '../src/db/order';

describe('computeWindow', () => {
  it('shows only the rows near the viewport, plus an overscan margin', () => {
    const w = computeWindow({ scrollTop: 6400, viewport: 640, rowHeight: 64, count: 50_000, overscan: 5 });
    expect(w.start).toBe(95);
    expect(w.end).toBe(115);
    expect(w.padTop).toBe(95 * 64);
    expect(w.padBottom).toBe((50_000 - 115) * 64);
    expect(w.total).toBe(3_200_000);
  });

  it('keeps the total height constant wherever the window is, so the scrollbar is honest', () => {
    for (const top of [0, 1234, 999_999, 3_199_000]) {
      const w = computeWindow({ scrollTop: top, viewport: 700, rowHeight: 64, count: 50_000 });
      expect(w.padTop + (w.end - w.start) * 64 + w.padBottom).toBe(w.total);
    }
  });

  it('clamps at both ends and copes with short or empty lists', () => {
    expect(computeWindow({ scrollTop: 0, viewport: 640, rowHeight: 64, count: 50_000, overscan: 5 }).start).toBe(0);
    const end = computeWindow({ scrollTop: 3_200_000, viewport: 640, rowHeight: 64, count: 50_000, overscan: 5 });
    expect(end.end).toBe(50_000);
    expect(end.padBottom).toBe(0);
    expect(computeWindow({ scrollTop: 0, viewport: 640, rowHeight: 64, count: 3 })).toMatchObject({ start: 0, end: 3, padBottom: 0 });
    expect(computeWindow({ scrollTop: 500, viewport: 640, rowHeight: 64, count: 0 })).toEqual({ start: 0, end: 0, padTop: 0, padBottom: 0, total: 0 });
    expect(computeWindow({ scrollTop: -50, viewport: -1, rowHeight: 64, count: 10 }).start).toBe(0);
  });

  it('renders a bounded number of rows for any catalogue size', () => {
    for (const count of [100, 10_000, 1_000_000]) {
      const w = computeWindow({ scrollTop: Math.floor(count / 2) * 64, viewport: 800, rowHeight: 64, count, overscan: 8 });
      expect(w.end - w.start).toBeLessThanOrEqual(Math.ceil(800 / 64) + 2 * 8 + 1);
    }
  });
});

describe('poster grid columns', () => {
  it('matches the Tailwind breakpoints the grids used before', () => {
    expect([320, 639, 640, 767, 768, 1023, 1024, 1279, 1280, 2560].map(columnsForWidth)).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
  });
});

describe('catalogue ordering', () => {
  it('orders channels by number, then by name with digits compared as numbers', () => {
    const out = sortChannels([
      { number: 100, name: 'B' }, { number: 10, name: 'Z' }, { number: 100, name: 'A' }, { number: 2, name: 'Y' },
    ]);
    expect(out.map((c) => `${c.number}${c.name}`)).toEqual(['2Y', '10Z', '100A', '100B']);
  });

  it('orders titles naturally and does not modify its input', () => {
    const input = [{ title: 'Movie 10' }, { title: 'Movie 2' }, { title: 'movie 1' }];
    expect(sortByTitle(input).map((t) => t.title)).toEqual(['movie 1', 'Movie 2', 'Movie 10']);
    expect(input[0].title).toBe('Movie 10');
  });
});
