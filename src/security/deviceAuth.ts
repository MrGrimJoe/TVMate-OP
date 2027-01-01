/**
 * "Use this device's password": the Android app asks the system lock screen; browsers ask the platform
 * authenticator (Face ID, Touch ID, Windows Hello or the device PIN) through WebAuthn. TVs use the PIN.
 */
import { hasNativeHost, nativeDeviceAuth, nativeHasDeviceLock } from '../platform/host';

const STORE = 'tvmate.deviceLock';
const isTv = () => document.documentElement.dataset.tv === 'true';
const read = () => { try { return localStorage.getItem(STORE); } catch { return null; } };
const challenge = () => crypto.getRandomValues(new Uint8Array(32));

/** Browsers can do this only after it has been switched on once; the Android app can at any time. */
export async function canEnrollDeviceLock(): Promise<boolean> {
  if (isTv() || hasNativeHost() || !window.isSecureContext || !window.PublicKeyCredential) return false;
  return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
}

export const deviceLockReady = (): boolean => !isTv() && (hasNativeHost() ? nativeHasDeviceLock() : Boolean(read()));

export async function enrollDeviceLock(): Promise<boolean> {
  try {
    const made = (await navigator.credentials.create({
      publicKey: {
        challenge: challenge(),
        rp: { name: 'TVMate' },
        user: { id: challenge(), name: 'parental-lock', displayName: 'TVMate parental lock' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
        timeout: 60_000,
      },
    })) as PublicKeyCredential | null;
    if (!made) return false;
    localStorage.setItem(STORE, btoa(String.fromCharCode(...new Uint8Array(made.rawId))));
    return true;
  } catch {
    return false;
  }
}

export function forgetDeviceLock(): void {
  try { localStorage.removeItem(STORE); } catch { /* storage is optional */ }
}

export async function verifyDeviceLock(): Promise<boolean> {
  if (hasNativeHost()) return nativeDeviceAuth();
  const id = read();
  if (!id) return false;
  try {
    const got = (await navigator.credentials.get({
      publicKey: {
        challenge: challenge(),
        allowCredentials: [{ type: 'public-key', id: Uint8Array.from(atob(id), (c) => c.charCodeAt(0)) }],
        userVerification: 'required',
        timeout: 60_000,
      },
    })) as PublicKeyCredential | null;
    // Bit 2 of the flags byte says the person, not just the device, was checked.
    const data = (got?.response as AuthenticatorAssertionResponse | undefined)?.authenticatorData;
    return Boolean(data && new Uint8Array(data)[32] & 0x04);
  } catch {
    return false;
  }
}
