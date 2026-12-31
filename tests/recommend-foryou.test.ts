import { describe, expect, it } from 'vitest';
import { resolveHomeWidgets } from '../src/media/homeLayout';
import { pickForYou } from '../src/media/recommend';
import type { HistoryEntry } from '../src/types/media';

const items = [
  ...Array.from({ length: 40 }, (_, i) => ({ id: `d${i}`, category: 'Drama' })),
  ...Array.from({ length: 40 }, (_, i) => ({ id: `a${i}`, category: 'Action' })),
];
const watched = [{ id: 'vod:d0', itemId: 'd0', kind: 'vod', updatedAt: Date.now() }] as HistoryEntry[];

describe('For you', () => {
  it('fills the row, leads with what is watched and skips watched titles', () => {
    const picks = pickForYou(watched, items);
    expect(picks).toHaveLength(30);
    expect(picks.map((p) => p.id)).not.toContain('d0');
    expect(picks[0].category).toBe('Drama');
    expect(picks.filter((p) => p.category === 'Drama').length).toBeGreaterThan(20);
    expect(picks.some((p) => p.category === 'Action')).toBe(true);
  });

  it('places the new rows second and third, also in a saved layout', () => {
    const have = ['featured', 'history', 'forYou', 'continue'] as const;
    const ids = (layout?: { order: string[]; hidden: string[] }) => resolveHomeWidgets([...have], layout).map((w) => w.id);
    expect(ids()).toEqual([...have]);
    expect(ids({ order: ['featured', 'continue'], hidden: [] })).toEqual([...have]);
  });
});
