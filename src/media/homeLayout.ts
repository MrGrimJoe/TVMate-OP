/**
 * Home is a set of widgets. A widget exists only when there is something to put in it, and the person decides
 * which of those to see and in what order.
 */
export type HomeWidgetId = 'featured' | 'history' | 'forYou' | 'continue' | 'recentChannels' | 'favorites' | 'movies' | 'series' | 'cameras';

export const DEFAULT_WIDGET_ORDER: HomeWidgetId[] = ['featured', 'history', 'forYou', 'continue', 'recentChannels', 'favorites', 'movies', 'series', 'cameras'];

export const WIDGET_LABELS: Record<HomeWidgetId, string> = {
  featured: 'Featured banner',
  history: 'History',
  forYou: 'For you',
  continue: 'Continue watching',
  recentChannels: 'Recent channels',
  favorites: 'Favorites',
  movies: 'Recently added movies',
  series: 'Series',
  cameras: 'Cameras',
};

export interface HomeLayout {
  order: string[];
  hidden: string[];
}

export interface ResolvedWidget {
  id: HomeWidgetId;
  hidden: boolean;
}

/**
 * `available` is what has data right now. The saved order is respected for those; anything new that has
 * appeared since is added at its default position; widgets that have nothing in them are not listed at all.
 */
export function resolveHomeWidgets(available: HomeWidgetId[], layout?: HomeLayout): ResolvedWidget[] {
  const have = new Set(available);
  const saved = (layout?.order ?? []).filter((id): id is HomeWidgetId => have.has(id as HomeWidgetId));
  const seen = new Set<string>(saved);
  const rest = DEFAULT_WIDGET_ORDER.filter((id) => have.has(id) && !seen.has(id));
  const order = [...saved, ...rest];
  // Layouts saved before these rows existed still get them near the top, not at the end.
  if (saved.length) {
    (['history', 'forYou'] as const).forEach((id, i) => {
      if (!rest.includes(id)) return;
      order.splice(order.indexOf(id), 1);
      order.splice(i + 1, 0, id);
    });
  }
  const hidden = new Set(layout?.hidden ?? []);
  return order.map((id) => ({ id, hidden: hidden.has(id) }));
}

/** Moves one widget a step up or down among the listed ones. */
export function moveWidget(order: HomeWidgetId[], id: HomeWidgetId, delta: -1 | 1): HomeWidgetId[] {
  const i = order.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
