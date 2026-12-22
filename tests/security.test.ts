import { describe, expect, it } from 'vitest';
import { fillXtreamCredentials, hasXtreamCredentialTokens, XT_PASS_TOKEN, XT_USER_TOKEN } from '../src/adapters/xtreamAdapter';
import { CredentialVault, hashPin, redactUrl, verifyPinHash } from '../src/security/cryptoVault';

describe('vault unlock', () => {
  it('does not stay unlocked after a wrong passphrase', async () => {
    const vault = new CredentialVault();
    expect(await vault.unlock('correct horse', [])).toBe(true);
    const record = await vault.encryptSecret('s1', 'hunter2');
    vault.lock();

    const fresh = new CredentialVault();
    expect(await fresh.unlock('wrong', [record])).toBe(false);
    expect(fresh.isUnlocked()).toBe(false);

    expect(await fresh.unlock('correct horse', [record])).toBe(true);
    expect(fresh.getSessionSecret('s1')).toBe('hunter2');
  });
});

describe('parental PIN', () => {
  it('uses a salted hash and verifies correctly', async () => {
    const a = await hashPin('1234');
    const b = await hashPin('1234');
    expect(a).not.toBe(b);
    expect(a.startsWith('v3$600000$')).toBe(true);
    expect(await verifyPinHash('1234', a)).toBe(true);
    expect(await verifyPinHash('4321', a)).toBe(false);
  });
});

describe('Xtream credentials', () => {
  it('fills placeholders only at play time and encodes values', () => {
    const stored = `https://p.example/live/${XT_USER_TOKEN}/${XT_PASS_TOKEN}/5.m3u8`;
    expect(hasXtreamCredentialTokens(stored)).toBe(true);
    const url = fillXtreamCredentials(stored, 'bob', 'p@ss/word');
    expect(url).toBe('https://p.example/live/bob/p%40ss%2Fword/5.m3u8');
    expect(hasXtreamCredentialTokens(url)).toBe(false);
  });
});

describe('redactUrl', () => {
  it('hides credentials in Xtream-style paths and sensitive query values', () => {
    expect(redactUrl('https://p.example/live/bob/secret/5.m3u8')).not.toContain('secret');
    expect(redactUrl('https://p.example/a.m3u8?token=abc123')).not.toContain('abc123');
    expect(redactUrl('https://p.example/a.m3u8')).toBe('https://p.example/a.m3u8');
  });
});
