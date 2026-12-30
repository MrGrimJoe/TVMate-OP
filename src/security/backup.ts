import { localDb } from '../db/indexedDb';
import { credentialVault, KDF_ITERATIONS } from './cryptoVault';

export const MIN_PASSPHRASE = 8;

export interface BackupData {
  sources: any[];
  cameras: any[];
  favorites: any[];
  history: any[];
  profiles: any[];
  vaultSecrets: any[];
  settings: any;
}

const toB64 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export async function sealBackup(data: BackupData, passphrase: string): Promise<string> {
  if (passphrase.length < MIN_PASSPHRASE) throw new Error(`Use at least ${MIN_PASSPHRASE} characters.`);
  if (!credentialVault.isWebCryptoAvailable()) throw new Error('Backups need a secure (https) address.');
  const { key, saltB64, iterations } = await credentialVault.deriveKey(passphrase);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data)));
  return JSON.stringify({ app: 'tvmate', version: 1, salt: saltB64, iterations, iv: toB64(iv), data: toB64(new Uint8Array(sealed)) });
}

export async function openBackup(text: string, passphrase: string): Promise<BackupData> {
  if (!credentialVault.isWebCryptoAvailable()) throw new Error('Backups need a secure (https) address.');
  let file: any;
  try { file = JSON.parse(text); } catch { file = null; }
  // The iteration cap stops a crafted file from freezing the app.
  if (file?.app !== 'tvmate' || file.version !== 1 || !(file.iterations <= KDF_ITERATIONS * 2)) {
    throw new Error('This is not a TVMate backup.');
  }
  try {
    const { key } = await credentialVault.deriveKey(passphrase, file.salt, file.iterations);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(file.iv) }, key, fromB64(file.data));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error('Wrong passphrase, or the file is damaged.');
  }
}

export async function collectBackup(): Promise<BackupData> {
  const [sources, cameras, favorites, history, profiles, vaultSecrets, settings] = await Promise.all([
    localDb.getSources(), localDb.getCameras(), localDb.getFavorites(), localDb.getHistory(),
    localDb.getProfiles(), localDb.getVaultSecrets(), localDb.getSettings(),
  ]);
  return { sources, cameras, favorites, history, profiles, vaultSecrets, settings };
}

/** Adds to what is here; entries with the same id and the settings are replaced. */
export async function restoreBackup(d: BackupData): Promise<void> {
  for (const s of d.sources ?? []) await localDb.saveSource(s);
  for (const c of d.cameras ?? []) await localDb.saveCamera(c);
  for (const f of d.favorites ?? []) await localDb.saveFavorite(f);
  for (const h of d.history ?? []) await localDb.saveHistory(h);
  for (const p of d.profiles ?? []) await localDb.saveProfile(p);
  for (const v of d.vaultSecrets ?? []) await localDb.saveVaultSecret(v);
  if (d.settings) {
    // Restoring must not be a way round a parental PIN already set on this device.
    const now = await localDb.getSettings();
    const keep = now?.parentalPinHash
      ? { parentalPinHash: now.parentalPinHash, lockedGroups: now.lockedGroups, lockedChannelIds: now.lockedChannelIds }
      : {};
    await localDb.saveSettings({ ...d.settings, ...keep });
  }
}
