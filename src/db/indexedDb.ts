import type { EncryptedVaultRecord } from '../security/cryptoVault';
import type {
  AppSettings,
  CameraSource,
  Channel,
  EpgProgram,
  FavoriteItem,
  HistoryEntry,
  MediaSource,
  SeriesItem,
  UserProfile,
  VodItem,
} from '../types/media';

const DB_NAME = 'tvmate_op_db';
const DB_VERSION = 3;

export type StoreName =
  | 'sources'
  | 'channels'
  | 'vod'
  | 'series'
  | 'epg'
  | 'cameras'
  | 'favorites'
  | 'history'
  | 'profiles'
  | 'settings'
  | 'vault_secrets'
  | 'rec_sessions'
  | 'rec_segments'
  | 'rec_blobs'
  | 'rec_log'
  | 'gallery_items'
  | 'gallery_blobs';

/** Stores that hold recordings. Kept separate from the app catalog so a reset can treat them on their own. */
export const RECORDING_STORES = ['rec_sessions', 'rec_segments', 'rec_blobs', 'rec_log'] as const;
export type RecordingStoreName = (typeof RECORDING_STORES)[number];

/** The user's own videos and photos. */
export const GALLERY_STORES = ['gallery_items', 'gallery_blobs'] as const;

interface SettingsRecord {
  id: 'app_settings';
  value: AppSettings;
}

class LocalDatabase {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is unavailable in this environment.'));
        return;
      }

      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = () => {
        const db = req.result;

        const createStore = (name: StoreName, keyPath = 'id', indexBySource = false) => {
          if (!db.objectStoreNames.contains(name)) {
            const store = db.createObjectStore(name, { keyPath });
            if (indexBySource) {
              store.createIndex('sourceId', 'sourceId', { unique: false });
            }
          }
        };

        createStore('sources', 'id', false);
        createStore('channels', 'id', true);
        createStore('vod', 'id', true);
        createStore('series', 'id', true);
        createStore('epg', 'id', true);
        createStore('cameras', 'id', false);
        createStore('favorites', 'id', false);
        createStore('history', 'id', false);
        createStore('profiles', 'id', false);
        createStore('settings', 'id', false);
        createStore('vault_secrets', 'id', false);

        // Version 2: recordings and their upload log.
        const createIndexed = (name: StoreName, indexes: Array<[string, string]>) => {
          if (db.objectStoreNames.contains(name)) return;
          const store = db.createObjectStore(name, { keyPath: 'id' });
          for (const [indexName, keyPath] of indexes) store.createIndex(indexName, keyPath, { unique: false });
        };
        createIndexed('rec_sessions', [['startedAt', 'startedAt']]);
        createIndexed('rec_segments', [['sessionId', 'sessionId'], ['status', 'status']]);
        createIndexed('rec_blobs', []);
        createIndexed('rec_log', [['sessionId', 'sessionId'], ['at', 'at']]);

        // Version 3: the gallery.
        createIndexed('gallery_items', []);
        createIndexed('gallery_blobs', []);
      };

      req.onsuccess = () => {
        const db = req.result;
        // Let a newer tab upgrade the schema instead of blocking it forever.
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB.'));
      req.onblocked = () => reject(new Error('IndexedDB is blocked by another open TVMate tab.'));
    }).catch((err) => {
      // Do not cache a failed open; the next call should try again.
      this.dbPromise = null;
      throw err;
    });

    return this.dbPromise;
  }

  // ---- Generic record access, used by the recording store ----
  getAllFrom<T>(storeName: StoreName): Promise<T[]> {
    return this.getAll<T>(storeName);
  }
  putInto<T>(storeName: StoreName, item: T): Promise<void> {
    return this.putOne(storeName, item);
  }
  deleteFrom(storeName: StoreName, id: string): Promise<void> {
    return this.deleteOne(storeName, id);
  }
  async getFrom<T>(storeName: StoreName, id: string): Promise<T | undefined> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const req = db.transaction(storeName, 'readonly').objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  }
  async getAllByIndex<T>(storeName: StoreName, indexName: string, key: IDBValidKey): Promise<T[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const req = db.transaction(storeName, 'readonly').objectStore(storeName).index(indexName).getAll(IDBKeyRange.only(key));
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
  }
  async clearStores(names: readonly StoreName[]): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([...names], 'readwrite');
      for (const n of names) tx.objectStore(n).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
    });
  }

  private async getAll<T>(storeName: StoreName): Promise<T[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
  }

  private async putOne<T>(storeName: StoreName, item: T): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted (storage full or blocked).'));
    });
  }

  private async deleteOne(storeName: StoreName, id: string): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted (storage full or blocked).'));
    });
  }

  private async replaceBySourceId<T extends { sourceId: string }>(
    storeName: StoreName,
    sourceId: string,
    items: T[]
  ): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const index = store.index('sourceId');
      const keyReq = index.getAllKeys(IDBKeyRange.only(sourceId));

      keyReq.onsuccess = () => {
        const keys = keyReq.result || [];
        for (const k of keys) {
          store.delete(k);
        }
        for (const item of items) {
          store.put(item);
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted (storage full or blocked).'));
    });
  }

  private async deleteBySourceId(storeName: StoreName, sourceId: string): Promise<void> {
    await this.replaceBySourceId(storeName, sourceId, []);
  }

  // Sources
  getSources(): Promise<MediaSource[]> {
    return this.getAll<MediaSource>('sources');
  }
  saveSource(source: MediaSource): Promise<void> {
    return this.putOne('sources', source);
  }
  async deleteSourceAndCatalog(sourceId: string): Promise<void> {
    await this.deleteOne('sources', sourceId);
    await Promise.all([
      this.deleteBySourceId('channels', sourceId),
      this.deleteBySourceId('vod', sourceId),
      this.deleteBySourceId('series', sourceId),
      this.deleteBySourceId('epg', sourceId),
    ]);
  }

  // Catalog stores (isolated per sourceId)
  getChannels(): Promise<Channel[]> {
    return this.getAll<Channel>('channels');
  }
  replaceSourceChannels(sourceId: string, items: Channel[]): Promise<void> {
    return this.replaceBySourceId('channels', sourceId, items);
  }

  getVod(): Promise<VodItem[]> {
    return this.getAll<VodItem>('vod');
  }
  replaceSourceVod(sourceId: string, items: VodItem[]): Promise<void> {
    return this.replaceBySourceId('vod', sourceId, items);
  }

  getSeries(): Promise<SeriesItem[]> {
    return this.getAll<SeriesItem>('series');
  }
  replaceSourceSeries(sourceId: string, items: SeriesItem[]): Promise<void> {
    return this.replaceBySourceId('series', sourceId, items);
  }
  saveSeriesItem(item: SeriesItem): Promise<void> {
    return this.putOne('series', item);
  }

  getEpg(): Promise<EpgProgram[]> {
    return this.getAll<EpgProgram>('epg');
  }
  replaceSourceEpg(sourceId: string, items: EpgProgram[]): Promise<void> {
    return this.replaceBySourceId('epg', sourceId, items);
  }

  // Cameras
  getCameras(): Promise<CameraSource[]> {
    return this.getAll<CameraSource>('cameras');
  }
  saveCamera(camera: CameraSource): Promise<void> {
    return this.putOne('cameras', camera);
  }
  deleteCamera(cameraId: string): Promise<void> {
    return this.deleteOne('cameras', cameraId);
  }

  // Favorites
  getFavorites(): Promise<FavoriteItem[]> {
    return this.getAll<FavoriteItem>('favorites');
  }
  saveFavorite(fav: FavoriteItem): Promise<void> {
    return this.putOne('favorites', fav);
  }
  deleteFavorite(id: string): Promise<void> {
    return this.deleteOne('favorites', id);
  }

  // History
  getHistory(): Promise<HistoryEntry[]> {
    return this.getAll<HistoryEntry>('history');
  }
  saveHistory(entry: HistoryEntry): Promise<void> {
    return this.putOne('history', entry);
  }
  deleteHistory(id: string): Promise<void> {
    return this.deleteOne('history', id);
  }
  async clearHistory(): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('history', 'readwrite');
      tx.objectStore('history').clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted (storage full or blocked).'));
    });
  }

  // Profiles
  getProfiles(): Promise<UserProfile[]> {
    return this.getAll<UserProfile>('profiles');
  }
  saveProfile(profile: UserProfile): Promise<void> {
    return this.putOne('profiles', profile);
  }
  deleteProfile(id: string): Promise<void> {
    return this.deleteOne('profiles', id);
  }

  // Settings
  async getSettings(): Promise<AppSettings | null> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('settings', 'readonly');
      const req = tx.objectStore('settings').get('app_settings');
      req.onsuccess = () => {
        const rec = req.result as SettingsRecord | undefined;
        resolve(rec?.value ?? null);
      };
      req.onerror = () => reject(req.error);
    });
  }
  saveSettings(settings: AppSettings): Promise<void> {
    return this.putOne<SettingsRecord>('settings', { id: 'app_settings', value: settings });
  }

  // Encrypted Vault Secrets
  getVaultSecrets(): Promise<EncryptedVaultRecord[]> {
    return this.getAll<EncryptedVaultRecord>('vault_secrets');
  }
  async getVaultSecret(id: string): Promise<EncryptedVaultRecord | null> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('vault_secrets', 'readonly');
      const req = tx.objectStore('vault_secrets').get(id);
      req.onsuccess = () => resolve((req.result as EncryptedVaultRecord) ?? null);
      req.onerror = () => reject(req.error);
    });
  }
  saveVaultSecret(record: EncryptedVaultRecord): Promise<void> {
    return this.putOne('vault_secrets', record);
  }
  deleteVaultSecret(id: string): Promise<void> {
    return this.deleteOne('vault_secrets', id);
  }

  async clearAllData(): Promise<void> {
    const db = await this.open();
    const stores: StoreName[] = [
      'sources',
      'channels',
      'vod',
      'series',
      'epg',
      'cameras',
      'favorites',
      'history',
      'profiles',
      'settings',
      'vault_secrets',
      ...RECORDING_STORES,
      ...GALLERY_STORES,
    ];
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      for (const s of stores) {
        tx.objectStore(s).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted (storage full or blocked).'));
    });
  }
}

export const localDb = new LocalDatabase();
