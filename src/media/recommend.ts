import type { HistoryEntry } from '../types/media';

type Item = { id: string; category: string };

const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;

/** "Frecency": every watch counts for its category, and counts half as much two weeks later. */
export function categoryScores(history: HistoryEntry[], items: Item[], now = Date.now()): Map<string, number> {
  const byId = new Map(items.map((i) => [i.id, i.category]));
  const scores = new Map<string, number>();
  for (const h of history) {
    const category = byId.get(h.seriesId ?? h.itemId);
    if (category) scores.set(category, (scores.get(category) ?? 0) + 0.5 ** ((now - h.updatedAt) / HALF_LIFE_MS));
  }
  return scores;
}

/** Categories as rows: the ones watched most come first, the rest by name. */
export function categoryRows<T extends Item>(items: T[], scores = new Map<string, number>()): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const list = groups.get(item.category);
    if (list) list.push(item);
    else groups.set(item.category, [item]);
  }
  return [...groups].sort((a, b) => (scores.get(b[0]) ?? 0) - (scores.get(a[0]) ?? 0) || a[0].localeCompare(b[0]));
}
