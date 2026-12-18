const DANGEROUS_PROTOCOLS = new Set([
  'javascript:',
  'data:',
  'vbscript:',
  'file:',
  'blob:',
  'about:',
]);

const ALLOWED_PROTOCOLS = new Set([
  'http:',
  'https:',
  'rtsp:',
  'rtsps:',
  'rtp:',
  'udp:',
  'ws:',
  'wss:',
  'webrtc:',
]);

export interface SanitizedUrlResult {
  valid: boolean;
  url: string;
  protocol: string;
  error?: string;
}

export function sanitizeUrl(rawInput: string): SanitizedUrlResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, url: '', protocol: '', error: 'URL cannot be empty.' };
  }

  // Reject control characters or embedded newlines
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return { valid: false, url: '', protocol: '', error: 'URL contains invalid control characters.' };
  }

  try {
    const parsed = new URL(trimmed);
    const proto = parsed.protocol.toLowerCase();

    if (DANGEROUS_PROTOCOLS.has(proto)) {
      return {
        valid: false,
        url: '',
        protocol: proto,
        error: `Blocked unsafe protocol (${proto}).`,
      };
    }

    if (!ALLOWED_PROTOCOLS.has(proto)) {
      return {
        valid: false,
        url: '',
        protocol: proto,
        error: `Unsupported URL scheme (${proto}).`,
      };
    }

    return {
      valid: true,
      url: parsed.toString(),
      protocol: proto,
    };
  } catch {
    return {
      valid: false,
      url: '',
      protocol: '',
      error: 'Enter a valid URL including scheme (e.g. https:// or rtsp://).',
    };
  }
}

export function redactUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      parsed.username = parsed.username ? '***' : '';
      parsed.password = parsed.password ? '***' : '';
    }
    const sensitiveParams = ['password', 'pass', 'pwd', 'token', 'auth', 'key', 'sig', 'signature', 'secret'];
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (sensitiveParams.some((p) => key.toLowerCase().includes(p))) {
        parsed.searchParams.set(key, '[REDACTED]');
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(/([?&](?:password|pass|pwd|token|auth|key|sig|secret)=)[^&]+/gi, '$1[REDACTED]');
  }
}

export function sanitizeText(input: unknown, maxLength = 500): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export async function hashPin(pin: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(`tvmate-op-pin-v1:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface EncryptedVaultRecord {
  id: string;
  saltB64: string;
  ivB64: string;
  cipherB64: string;
  updatedAt: number;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export class CredentialVault {
  private unlockedKey: CryptoKey | null = null;
  private activeSalt: Uint8Array | null = null;
  private sessionSecrets = new Map<string, string>();

  isWebCryptoAvailable(): boolean {
    return typeof window !== 'undefined' && !!window.crypto?.subtle;
  }

  isUnlocked(): boolean {
    return this.unlockedKey !== null;
  }

  lock(): void {
    this.unlockedKey = null;
    this.activeSalt = null;
    this.sessionSecrets.clear();
  }

  setSessionSecret(secretId: string, secretValue: string): void {
    this.sessionSecrets.set(secretId, secretValue);
  }

  getSessionSecret(secretId: string): string | undefined {
    return this.sessionSecrets.get(secretId);
  }

  clearSessionSecret(secretId: string): void {
    this.sessionSecrets.delete(secretId);
  }

  async deriveKey(passphrase: string, existingSaltB64?: string): Promise<{ key: CryptoKey; saltB64: string }> {
    const encoder = new TextEncoder();
    const saltBytes = existingSaltB64
      ? fromBase64(existingSaltB64)
      : crypto.getRandomValues(new Uint8Array(16));

    const baseKey = await crypto.subtle.importKey(
      'raw',
      encoder.encode(passphrase),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    const aesKey = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes.buffer as ArrayBuffer,
        iterations: 150000,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    this.unlockedKey = aesKey;
    this.activeSalt = saltBytes;
    return { key: aesKey, saltB64: toBase64(saltBytes) };
  }

  async encryptSecret(id: string, plaintext: string, passphrase?: string): Promise<EncryptedVaultRecord> {
    let key = this.unlockedKey;
    let saltBytes = this.activeSalt;

    if (!key) {
      if (!passphrase) {
        throw new Error('Vault is locked. Unlock with your vault passphrase first.');
      }
      const derived = await this.deriveKey(passphrase);
      key = derived.key;
      saltBytes = fromBase64(derived.saltB64);
    }

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(plaintext);
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

    this.sessionSecrets.set(id, plaintext);

    return {
      id,
      saltB64: toBase64(saltBytes || crypto.getRandomValues(new Uint8Array(16))),
      ivB64: toBase64(iv),
      cipherB64: toBase64(new Uint8Array(cipherBuf)),
      updatedAt: Date.now(),
    };
  }

  async decryptSecret(record: EncryptedVaultRecord, passphrase?: string): Promise<string> {
    let key = this.unlockedKey;
    if (!key) {
      if (!passphrase) {
        throw new Error('Vault is locked. Enter your passphrase to unlock stored credentials.');
      }
      const derived = await this.deriveKey(passphrase, record.saltB64);
      key = derived.key;
    }

    const iv = fromBase64(record.ivB64);
    const cipher = fromBase64(record.cipherB64);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
      key,
      cipher.buffer as ArrayBuffer
    );
    const plaintext = new TextDecoder().decode(plainBuf);
    this.sessionSecrets.set(record.id, plaintext);
    return plaintext;
  }
}

export const credentialVault = new CredentialVault();
