import { useCallback, useState } from 'react';

/** How the gallery is organised: albums, favorites and recently deleted. Holds ids only; the files stay where they are. */
export interface Library {
  albums: Array<{ id: string; name: string; items: string[] }>;
  favorites: string[];
  /** Item id to the time it was deleted. */
  trash: Record<string, number>;
}

const KEY = 'tvmate.gallery.library';
export const KEEP_DELETED_MS = 30 * 864e5;
const empty = (): Library => ({ albums: [], favorites: [], trash: {} });

export function readLibrary(): Library {
  try {
    return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return empty();
  }
}

export function useLibrary() {
  const [library, setLibrary] = useState(readLibrary);
  const update = useCallback((next: (l: Library) => Library) => {
    setLibrary((l) => {
      const n = next(l);
      try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* Kept for this visit only. */ }
      return n;
    });
  }, []);
  return [library, update] as const;
}
