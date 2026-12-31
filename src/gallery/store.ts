import { localDb } from '../db/indexedDb';

/** A video or photo the user brought in, or made with the editor. The file itself is stored separately. */
export interface GalleryItem {
  id: string;
  name: string;
  kind: 'video' | 'image';
  mime: string;
  bytes: number;
  addedAt: number;
  /** Seconds; zero for photos. */
  duration: number;
  width: number;
  height: number;
  /** Small JPEG as a data URL, when the file could be read. */
  poster?: string;
  edited?: boolean;
  /** Device folder it came from, usually named after the app that saved it. Shown as an album. */
  folder?: string;
}

export interface GalleryStore {
  list(): Promise<GalleryItem[]>;
  add(item: GalleryItem, blob: Blob): Promise<void>;
  update(item: GalleryItem): Promise<void>;
  getBlob(id: string): Promise<Blob | undefined>;
  remove(id: string): Promise<void>;
}

const newest = (a: GalleryItem, b: GalleryItem) => b.addedAt - a.addedAt;

export const idbGalleryStore: GalleryStore = {
  async list() {
    return (await localDb.getAllFrom<GalleryItem>('gallery_items')).sort(newest);
  },
  async add(item, blob) {
    // The file goes first: a listed item must never point at data that was not stored.
    await localDb.putInto('gallery_blobs', { id: item.id, blob });
    await localDb.putInto('gallery_items', item);
  },
  update: (item) => localDb.putInto('gallery_items', item),
  async getBlob(id) {
    return (await localDb.getFrom<{ id: string; blob: Blob }>('gallery_blobs', id))?.blob;
  },
  async remove(id) {
    await localDb.deleteFrom('gallery_items', id);
    await localDb.deleteFrom('gallery_blobs', id);
  },
};

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|bmp|avif|heic)$/i;
const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|ts|m2ts|mts)$/i;

/** Android often hands over files with no type, so the name is consulted too. */
export function kindOfFile(file: { name: string; type: string }): 'video' | 'image' | null {
  // ".ts" is also TypeScript; its reported type is not to be trusted either way.
  if (VIDEO_EXT.test(file.name) || file.type.startsWith('video/')) return 'video';
  if (IMAGE_EXT.test(file.name) || file.type.startsWith('image/')) return 'image';
  return null;
}
