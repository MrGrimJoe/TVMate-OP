import type { MediaSource } from '../types/media';

export const REFRESH_AFTER_MS = 2 * 60 * 60 * 1000;
/** A refresh that left a section out is worth asking for again much sooner. */
export const PARTIAL_AFTER_MS = 15 * 60 * 1000;
/** After an attempt, wait this long. Panels block addresses that keep failing to sign in. */
export const RETRY_AFTER_MS = 15 * 60 * 1000;

/** Sources with a remote address whose saved copy is old enough to fetch again. */
export function dueSources(sources: MediaSource[], attempted: Map<string, number>, now = Date.now()): MediaSource[] {
  return sources.filter(
    (s) =>
      s.enabled &&
      Boolean(s.url) &&
      s.type !== 'direct' &&
      now - (s.lastSyncedAt ?? 0) >= (s.status?.partial ? PARTIAL_AFTER_MS : REFRESH_AFTER_MS) &&
      now - (attempted.get(s.id) ?? 0) >= RETRY_AFTER_MS
  );
}
