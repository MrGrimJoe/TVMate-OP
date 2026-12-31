import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { syncDeviceMedia } from './deviceSync';
import { idbGalleryStore, kindOfFile, type GalleryItem, type GalleryStore } from './store';

interface GalleryContextValue {
  items: GalleryItem[];
  ready: boolean;
  /** Returns one message per file that could not be added. */
  addFiles: (files: File[], opts?: { edited?: boolean; folder?: string }) => Promise<string[]>;
  remove: (id: string) => Promise<void>;
  getBlob: (id: string) => Promise<Blob | undefined>;
  reload: () => Promise<void>;
}

const Ctx = createContext<GalleryContextValue | null>(null);

export const GalleryProvider: React.FC<{ children: React.ReactNode; store?: GalleryStore }> = ({ children, store = idbGalleryStore }) => {
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [ready, setReady] = useState(false);

  const reload = useCallback(async () => {
    try {
      setItems(await store.list());
    } catch {
      // Storage unavailable: the gallery is simply empty.
    } finally {
      setReady(true);
    }
  }, [store]);
  useEffect(() => void reload(), [reload]);

  const addFiles = useCallback<GalleryContextValue['addFiles']>(
    async (files, opts) => {
      const problems: string[] = [];
      const { probeMedia } = await import('../editor/media');
      // Ask once that the browser not evict these under storage pressure.
      void navigator.storage?.persist?.().catch(() => undefined);
      for (const file of files) {
        const kind = kindOfFile(file);
        if (!kind) {
          problems.push(`${file.name} is not a video or a picture.`);
          continue;
        }
        try {
          const info = await probeMedia(file, kind === 'image');
          await store.add(
            {
              id: `gal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
              name: file.name.slice(0, 120),
              kind,
              mime: file.type,
              bytes: file.size,
              addedAt: file.lastModified || Date.now(),
              duration: info.duration,
              width: info.width,
              height: info.height,
              poster: info.poster,
              edited: opts?.edited,
              folder: opts?.folder,
            },
            file
          );
        } catch (error) {
          const full = error instanceof DOMException && error.name === 'QuotaExceededError';
          problems.push(`${file.name}: ${full ? 'there is not enough storage left.' : error instanceof Error ? error.message : 'could not be opened.'}`);
        }
      }
      await reload();
      return problems;
    },
    [store, reload]
  );

  const synced = React.useRef(false);
  useEffect(() => {
    if (!ready || synced.current) return;
    synced.current = true;
    // Refused permission or an older wrapper: the gallery keeps what it has.
    void syncDeviceMedia((file, folder) => addFiles([file], { folder })).catch(() => undefined);
  }, [ready, addFiles]);

  const remove = useCallback(
    async (id: string) => {
      await store.remove(id);
      await reload();
    },
    [store, reload]
  );
  const getBlob = useCallback((id: string) => store.getBlob(id), [store]);

  const value = useMemo(() => ({ items, ready, addFiles, remove, getBlob, reload }), [items, ready, addFiles, remove, getBlob, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export function useGallery(): GalleryContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useGallery must be used inside GalleryProvider.');
  return v;
}
