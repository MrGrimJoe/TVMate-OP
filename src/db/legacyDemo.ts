/**
 * Older builds filled a new install with demo channels, films, a series and two cameras. This removes
 * what those builds left in IndexedDB. Anything the person added or repointed themselves is kept.
 */
import { localDb } from './indexedDb';

export const DEMO_SOURCE_ID = 'src_public_open_media_pack';

const DEMO_CAMERAS: Record<string, string> = {
  sample_cam_1: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
  sample_cam_2: 'rtsp://192.168.1.50:554/stream1',
};

export async function removeDemoContent(db: typeof localDb = localDb): Promise<void> {
  const [sources, cameras, favorites, history] = await Promise.all([
    db.getSources(), db.getCameras(), db.getFavorites(), db.getHistory(),
  ]);
  const demoCameras = cameras.filter((c) => DEMO_CAMERAS[c.id] === c.address);
  const demoCameraIds = new Set(demoCameras.map((c) => c.id));
  const isDemo = (x: { sourceId?: string; itemId: string }) =>
    x.sourceId === DEMO_SOURCE_ID || demoCameraIds.has(x.itemId);

  await Promise.all([
    ...(sources.some((s) => s.id === DEMO_SOURCE_ID) ? [db.deleteSourceAndCatalog(DEMO_SOURCE_ID)] : []),
    ...demoCameras.map((c) => db.deleteCamera(c.id)),
    ...favorites.filter(isDemo).map((f) => db.deleteFavorite(f.id)),
    ...history.filter(isDemo).map((h) => db.deleteHistory(h.id)),
  ]);
}
