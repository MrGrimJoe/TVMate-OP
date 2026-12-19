/**
 * Per-install identity. Instead of a shared secret, each install owns a non-extractable ECDSA P-256 key.
 * The public key is registered once with the backend; every later request is signed with the private key,
 * which never leaves this device. A copied request cannot be replayed (timestamp + nonce are signed).
 */

const DB_NAME = 'tvmate-provider';
const DB_VERSION = 1;
const STORE_IDENTITY = 'identity';
const STORE_CONNECTIONS = 'connections';

export interface StoredIdentity {
  id: 'install';
  privateKey: CryptoKey;
  publicJwk: JsonWebKey;
  /** Set once the backend has accepted the public key. */
  installId?: string;
  createdAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function openProviderDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_IDENTITY)) db.createObjectStore(STORE_IDENTITY, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_CONNECTIONS)) db.createObjectStore(STORE_CONNECTIONS, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Could not open provider database.'));
    };
  });
  return dbPromise;
}

export async function idbGetAll<T>(store: string): Promise<T[]> {
  const db = await openProviderDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

export async function idbPut<T>(store: string, value: T): Promise<void> {
  const db = await openProviderDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbDelete(store: string, key: string): Promise<void> {
  const db = await openProviderDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbClear(store: string): Promise<void> {
  const db = await openProviderDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export const STORES = { identity: STORE_IDENTITY, connections: STORE_CONNECTIONS } as const;

const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' } as const;

export async function loadOrCreateIdentity(): Promise<StoredIdentity> {
  const existing = (await idbGetAll<StoredIdentity>(STORE_IDENTITY))[0];
  if (existing) return existing;
  const pair = await crypto.subtle.generateKey(ECDSA, false, ['sign', 'verify']);
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const identity: StoredIdentity = {
    id: 'install',
    privateKey: pair.privateKey,
    publicJwk,
    createdAt: Date.now(),
  };
  await idbPut(STORE_IDENTITY, identity);
  return identity;
}

export async function saveInstallId(identity: StoredIdentity, installId: string): Promise<StoredIdentity> {
  const next = { ...identity, installId };
  await idbPut(STORE_IDENTITY, next);
  return next;
}

export async function resetIdentity(): Promise<void> {
  await idbClear(STORE_IDENTITY);
}

export function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Base64Url(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toBase64Url(digest);
}

/**
 * Canonical string the backend must rebuild and verify:
 *   METHOD \n path-with-query \n timestamp-ms \n nonce \n base64url(sha256(body))
 */
export function buildSigningString(
  method: string,
  pathWithQuery: string,
  timestamp: string,
  nonce: string,
  bodyHash: string
): string {
  return [method.toUpperCase(), pathWithQuery, timestamp, nonce, bodyHash].join('\n');
}

export async function signRequest(
  identity: StoredIdentity,
  method: string,
  pathWithQuery: string,
  body: string
): Promise<{ timestamp: string; nonce: string; signature: string }> {
  const timestamp = String(Date.now());
  const nonce = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
  const bodyHash = await sha256Base64Url(body);
  const message = buildSigningString(method, pathWithQuery, timestamp, nonce, bodyHash);
  // WebCrypto returns the raw IEEE P1363 (r||s) form, which Workers' WebCrypto verifies directly.
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    identity.privateKey,
    new TextEncoder().encode(message)
  );
  return { timestamp, nonce, signature: toBase64Url(sig) };
}
