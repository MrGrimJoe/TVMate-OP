/**
 * A password kept on this device only, for screens where nobody wants to type a vault passphrase
 * (a TV logged in from a phone). The key cannot be exported, so a backup file does not carry it.
 */
export interface DeviceSecret {
  key: CryptoKey;
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

export async function sealForDevice(secret: string): Promise<DeviceSecret> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(secret));
  return { key, iv, data };
}

/** Undefined when it cannot be opened, for example after a restore from a backup. */
export async function openDeviceSecret(sealed: DeviceSecret): Promise<string | undefined> {
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv }, sealed.key, sealed.data));
  } catch {
    return undefined;
  }
}
