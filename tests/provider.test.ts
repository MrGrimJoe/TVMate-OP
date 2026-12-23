import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearPendingInvitation,
  extractInvitationToken,
  readPendingInvitation,
  savePendingInvitation,
} from '../src/provider/invite';
import { buildSigningString, sha256Base64Url, signRequest, toBase64Url } from '../src/provider/installIdentity';
import { parseConnection, parseInvitationPreview, parseProvisionedSource, ProviderApiError } from '../src/provider/api';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv12_-';

describe('invitation links', () => {
  it('extracts the token from links, paths and bare tokens', () => {
    expect(extractInvitationToken(`https://tvmate.example/i/${TOKEN}`)).toBe(TOKEN);
    expect(extractInvitationToken(`/i/${TOKEN}/`)).toBe(TOKEN);
    expect(extractInvitationToken(`https://x.example/#invite=${TOKEN}`)).toBe(TOKEN);
    expect(extractInvitationToken(TOKEN)).toBe(TOKEN);
  });

  it('rejects ordinary media URLs and malformed tokens', () => {
    expect(extractInvitationToken('https://cdn.example/live/stream.m3u8')).toBeNull();
    expect(extractInvitationToken('https://x.example/i/short')).toBeNull();
    expect(extractInvitationToken('https://x.example/i/' + 'a'.repeat(200))).toBeNull();
    expect(extractInvitationToken('')).toBeNull();
    expect(extractInvitationToken('javascript:alert(1)')).toBeNull();
  });
});

describe('pending invitation storage', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
  });
  afterEach(() => {
    delete (globalThis as any).localStorage;
  });

  it('round-trips and clears', () => {
    savePendingInvitation(TOKEN);
    expect(readPendingInvitation()).toBe(TOKEN);
    clearPendingInvitation();
    expect(readPendingInvitation()).toBeNull();
  });

  it('expires after 24 hours', () => {
    savePendingInvitation(TOKEN, 1_000);
    expect(readPendingInvitation(1_000 + 23 * 3600_000)).toBe(TOKEN);
    expect(readPendingInvitation(1_000 + 25 * 3600_000)).toBeNull();
    expect(store.size).toBe(0);
  });

  it('discards corrupt records', () => {
    store.set('tvmate.pendingInvitation', '{"token":42}');
    expect(readPendingInvitation()).toBeNull();
  });
});

describe('request signing', () => {
  it('builds the documented canonical string', () => {
    expect(buildSigningString('post', '/v1/x?a=1', '1700', 'nonce', 'hash')).toBe('POST\n/v1/x?a=1\n1700\nnonce\nhash');
  });

  it('produces a signature the matching public key verifies, and rejects tampering', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    const identity = { id: 'install' as const, privateKey: pair.privateKey, publicJwk: {}, createdAt: 0, installId: 'inst_1' };
    const body = JSON.stringify({ token: TOKEN });
    const sig = await signRequest(identity, 'POST', '/v1/invitations/redeem', body);

    const verify = async (message: string) => {
      const raw = Uint8Array.from(atob(sig.signature.replace(/-/g, '+').replace(/_/g, '/') + '=='.slice(0, (4 - (sig.signature.length % 4)) % 4)), (c) => c.charCodeAt(0));
      return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, raw, new TextEncoder().encode(message));
    };
    const good = buildSigningString('POST', '/v1/invitations/redeem', sig.timestamp, sig.nonce, await sha256Base64Url(body));
    expect(await verify(good)).toBe(true);
    const tampered = buildSigningString('POST', '/v1/invitations/redeem', sig.timestamp, sig.nonce, await sha256Base64Url(body + ' '));
    expect(await verify(tampered)).toBe(false);
  });

  it('never repeats a nonce', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const identity = { id: 'install' as const, privateKey: pair.privateKey, publicJwk: {}, createdAt: 0, installId: 'i' };
    const nonces = new Set<string>();
    for (let i = 0; i < 50; i++) nonces.add((await signRequest(identity, 'GET', '/v1/connections/x', '')).nonce);
    expect(nonces.size).toBe(50);
    expect(toBase64Url(new Uint8Array([251, 255]))).not.toMatch(/[+/=]/);
  });
});

const goodPreview = {
  invitation: {
    provider: { id: 'p1', name: 'Acme TV', logoUrl: 'https://cdn.acme.example/logo.png' },
    title: 'Welcome',
    description: 'Your Acme subscription.',
    entitlement: { type: 'provider_subscription', label: '12 months', summary: 'Full access' },
    expiresAt: Date.now() + 1e6,
    dataSharing: {
      purpose: 'To create your account.',
      version: '3',
      fields: [{ field: 'install_reference', label: 'Install reference', description: 'Random ID', required: true }],
    },
  },
};

describe('response validation', () => {
  it('accepts a well-formed preview', () => {
    const p = parseInvitationPreview(goodPreview);
    expect(p.provider.name).toBe('Acme TV');
    expect(p.dataSharing.version).toBe('3');
  });

  it('drops non-https logos', () => {
    const p = parseInvitationPreview({
      invitation: { ...goodPreview.invitation, provider: { id: 'p1', name: 'A', logoUrl: 'http://insecure.example/l.png' } },
    });
    expect(p.provider.logoUrl).toBeUndefined();
  });

  it('refuses data fields this app version cannot supply', () => {
    const raw = {
      invitation: {
        ...goodPreview.invitation,
        dataSharing: { ...goodPreview.invitation.dataSharing, fields: [{ field: 'home_address', label: 'x', required: true }] },
      },
    };
    expect(() => parseInvitationPreview(raw)).toThrow(ProviderApiError);
  });

  it('rejects unknown connection statuses', () => {
    expect(() => parseConnection({ id: 'c1', providerName: 'A', status: 'bogus' })).toThrow();
  });

  it('validates provisioned sources', () => {
    expect(parseProvisionedSource({ type: 'xtream', url: 'https://a.example', username: 'u', password: 'p' })?.type).toBe('xtream');
    expect(parseProvisionedSource({ type: 'xtream', url: 'https://a.example', username: 'u' })).toBeUndefined();
    expect(parseProvisionedSource({ type: 'm3u', url: 'javascript:alert(1)' })).toBeUndefined();
    expect(parseProvisionedSource({ type: 'stalker', url: 'https://a.example', macAddress: 'nope' })).toBeUndefined();
    expect(parseProvisionedSource({ type: 'stalker', url: 'https://a.example', macAddress: '00:1A:79:00:00:01' })?.type).toBe('stalker');
  });
});

describe('error codes shared with the backend', () => {
  it('has copy for every code the site can return', async () => {
    const { INVITATION_ERROR_COPY } = await import('../src/provider/types');
    for (const code of ['invitation_expired', 'invitation_used', 'invitation_revoked', 'invitation_invalid', 'provider_unavailable', 'rate_limited', 'disclosure_changed', 'unsupported_request']) {
      expect(INVITATION_ERROR_COPY[code as keyof typeof INVITATION_ERROR_COPY], code).toBeTruthy();
    }
  });
});
