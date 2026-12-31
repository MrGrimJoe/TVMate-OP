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

/**
 * Unwatched titles for the For you row. Categories take turns in proportion to how much they are watched,
 * so favourites lead and the rest still get a look in. Within a category the newest come first.
 */
export function pickForYou<T extends Item & { addedAt?: number }>(
  history: HistoryEntry[],
  items: T[],
  limit = 30,
  now = Date.now()
): T[] {
  const scores = categoryScores(history, items, now);
  const seen = new Set(history.map((h) => h.seriesId ?? h.itemId));
  const fresh = items.filter((i) => !seen.has(i.id)).sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
  return categoryRows(fresh, scores)
    .flatMap(([category, list]) => {
      const weight = (scores.get(category) ?? 0) + 0.1;
      return list.slice(0, limit).map((item, i) => ({ item, turn: (i + 1) / weight }));
    })
    .sort((a, b) => a.turn - b.turn)
    .slice(0, limit)
    .map((x) => x.item);
}
