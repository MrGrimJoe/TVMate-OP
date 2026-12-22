import { describe, expect, it } from 'vitest';
import {
  CredentialVault,
  KDF_ITERATIONS,
  KDF_ITERATIONS_LEGACY,
  hashPin,
  pinHashNeedsUpgrade,
  verifyPinHash,
  type EncryptedVaultRecord,
} from '../src/security/cryptoVault';

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

/** Builds a record exactly as 0.1.x wrote it: 150,000 iterations and no `iterations` field. */
async function legacyRecord(id: string, plain: string, passphrase: string): Promise<EncryptedVaultRecord> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: KDF_ITERATIONS_LEGACY, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain));
  return { id, saltB64: b64(salt), ivB64: b64(iv), cipherB64: b64(new Uint8Array(cipher)), updatedAt: 1 };
}

describe('PIN hash versions', () => {
  it('writes v3 with the current iteration count and does not need an upgrade', async () => {
    const h = await hashPin('2468');
    expect(h.startsWith(`v3$${KDF_ITERATIONS}$`)).toBe(true);
    expect(pinHashNeedsUpgrade(h)).toBe(false);
  });

  it('still verifies a 0.1.x v2 hash and flags it for upgrade', async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode('1357'), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, base, 256);
    const v2 = `v2$${b64(salt)}$${b64(new Uint8Array(bits))}`;
    expect(await verifyPinHash('1357', v2)).toBe(true);
    expect(await verifyPinHash('0000', v2)).toBe(false);
    expect(pinHashNeedsUpgrade(v2)).toBe(true);
  });

  it('rejects a v3 hash with an absurd iteration count instead of hanging', async () => {
    expect(await verifyPinHash('1', 'v3$999999999$AAAA$AAAA')).toBe(false);
    expect(await verifyPinHash('1', 'v3$10$AAAA$AAAA')).toBe(false);
  });
});

describe('vault key upgrade', () => {
  it('unlocks a legacy vault, re-keys it at 600k and the new records still open', async () => {
    const records = [await legacyRecord('a', 'secret-a', 'pass phrase'), await legacyRecord('b', 'secret-b', 'pass phrase')];
    const vault = new CredentialVault();
    expect(await vault.unlock('pass phrase', records)).toBe(true);
    expect(vault.getSessionSecret('b')).toBe('secret-b');

    const upgraded = await vault.upgradeRecords('pass phrase', records);
    expect(upgraded).toHaveLength(2);
    expect(upgraded.every((r) => r.iterations === KDF_ITERATIONS)).toBe(true);

    const reopened = new CredentialVault();
    expect(await reopened.unlock('pass phrase', upgraded)).toBe(true);
    expect(reopened.getSessionSecret('a')).toBe('secret-a');
    expect(reopened.getSessionSecret('b')).toBe('secret-b');
  });

  it('does nothing when the vault is already current', async () => {
    const vault = new CredentialVault();
    await vault.unlock('x', []);
    const rec = await vault.encryptSecret('s', 'v');
    expect(rec.iterations).toBe(KDF_ITERATIONS);
    expect(await vault.upgradeRecords('x', [rec])).toEqual([]);
  });

  it('refuses to re-key when a record could not be read, so nothing is lost', async () => {
    const good = await legacyRecord('good', 'ok', 'pw');
    const bad = { ...(await legacyRecord('bad', 'x', 'different')), id: 'bad' };
    const vault = new CredentialVault();
    expect(await vault.unlock('pw', [good, bad])).toBe(true);
    expect(await vault.upgradeRecords('pw', [good, bad])).toEqual([]);
  });
});
