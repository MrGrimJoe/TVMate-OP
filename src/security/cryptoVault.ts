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
  'rtmp:',
  'rtmps:',
  'srt:',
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
    // Xtream-style stream URLs carry "<user>/<password>" in the path: /live|movie|series/<user>/<pass>/<id>
    parsed.pathname = parsed.pathname.replace(
      /\/(live|movie|series|timeshift)\/[^/]+\/[^/]+\//i,
      '/$1/***/***/'
    );
    // The short Xtream form has no prefix: /<user>/<password>/<number>.
    parsed.pathname = parsed.pathname.replace(/^\/[^/*]+\/[^/*]+\/(\d+(\.\w+)?)$/, '/***/***/$1');
    const sensitiveParams = ['password', 'pass', 'pwd', 'token', 'auth', 'key', 'sig', 'signature', 'secret', 'mac'];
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

async function legacyPinHash(pin: string): Promise<string> {
  const data = new TextEncoder().encode(`tvmate-op-pin-v1:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Iteration count used before 0.2. Existing vaults and PIN hashes keep verifying with it, then upgrade. */
export const KDF_ITERATIONS_LEGACY = 150_000;
/** Current OWASP guidance for PBKDF2-HMAC-SHA256. */
export const KDF_ITERATIONS = 600_000;

async function pbkdf2Pin(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt.buffer as ArrayBuffer, iterations, hash: 'SHA-256' },
    baseKey,
    256
  );
  return new Uint8Array(bits);
}

/** Hashes a parental PIN with a random per-install salt (PBKDF2). Format: v3$<iterations>$<salt>$<hash>. */
export async function hashPin(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2Pin(pin, salt, KDF_ITERATIONS);
  return `v3$${KDF_ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}

/** True when a stored PIN hash was made with an older format or a lower iteration count. */
export function pinHashNeedsUpgrade(stored: string): boolean {
  if (!stored.startsWith('v3$')) return true;
  const iterations = Number(stored.split('$')[1]);
  return !Number.isFinite(iterations) || iterations < KDF_ITERATIONS;
}

/** Verifies a PIN against a stored hash. Understands the older unsalted format too. */
export async function verifyPinHash(pin: string, stored: string): Promise<boolean> {
  if (stored.startsWith('v3$')) {
    const [, iterText, saltB64, hashB64] = stored.split('$');
    const iterations = Number(iterText);
    // Refuse absurd values so a tampered record cannot freeze the tab.
    if (!saltB64 || !hashB64 || !Number.isInteger(iterations) || iterations < 1000 || iterations > 5_000_000) return false;
    const candidate = toBase64(await pbkdf2Pin(pin, fromBase64(saltB64), iterations));
    return candidate === hashB64;
  }
  if (stored.startsWith('v2$')) {
    const [, saltB64, hashB64] = stored.split('$');
    if (!saltB64 || !hashB64) return false;
    const candidate = toBase64(await pbkdf2Pin(pin, fromBase64(saltB64), KDF_ITERATIONS_LEGACY));
    return candidate === hashB64;
  }
  return (await legacyPinHash(pin)) === stored;
}

export interface EncryptedVaultRecord {
  id: string;
  saltB64: string;
  ivB64: string;
  cipherB64: string;
  updatedAt: number;
  /** PBKDF2 iterations used for this record's key. Missing on records written before 0.2 (150,000). */
  iterations?: number;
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
  private activeIterations = KDF_ITERATIONS;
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
    this.activeIterations = KDF_ITERATIONS;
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

  async deriveKey(
    passphrase: string,
    existingSaltB64?: string,
    iterations: number = KDF_ITERATIONS
  ): Promise<{ key: CryptoKey; saltB64: string; iterations: number }> {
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
        iterations,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    // The key is NOT activated here: a wrong passphrase must never leave the vault "unlocked".
    return { key: aesKey, saltB64: toBase64(saltBytes), iterations };
  }

  private async decryptWith(key: CryptoKey, record: EncryptedVaultRecord): Promise<string> {
    const iv = fromBase64(record.ivB64);
    const cipher = fromBase64(record.cipherB64);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
      key,
      cipher.buffer as ArrayBuffer
    );
    return new TextDecoder().decode(plainBuf);
  }

  /**
   * Unlocks the vault. With stored secrets the passphrase is verified by decrypting the first one;
   * the key becomes active only if that succeeds. With no secrets yet, the passphrase sets up a new vault.
   */
  async unlock(passphrase: string, records: EncryptedVaultRecord[]): Promise<boolean> {
    if (!passphrase) return false;
    try {
      if (records.length === 0) {
        const fresh = await this.deriveKey(passphrase);
        this.unlockedKey = fresh.key;
        this.activeSalt = fromBase64(fresh.saltB64);
        this.activeIterations = fresh.iterations;
        return true;
      }

      const first = records[0];
      const firstIterations = first.iterations ?? KDF_ITERATIONS_LEGACY;
      const derived = await this.deriveKey(passphrase, first.saltB64, firstIterations);
      const firstPlain = await this.decryptWith(derived.key, first); // throws on wrong passphrase

      this.unlockedKey = derived.key;
      this.activeSalt = fromBase64(first.saltB64);
      this.activeIterations = firstIterations;
      this.sessionSecrets.set(first.id, firstPlain);

      for (const rec of records.slice(1)) {
        try {
          const recIterations = rec.iterations ?? KDF_ITERATIONS_LEGACY;
          const key =
            rec.saltB64 === first.saltB64 && recIterations === firstIterations
              ? derived.key
              : (await this.deriveKey(passphrase, rec.saltB64, recIterations)).key;
          this.sessionSecrets.set(rec.id, await this.decryptWith(key, rec));
        } catch {
          // One damaged record must not lock the user out of the rest.
        }
      }
      return true;
    } catch {
      this.unlockedKey = null;
      this.activeSalt = null;
      return false;
    }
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
      this.unlockedKey = key;
      this.activeSalt = saltBytes;
      this.activeIterations = derived.iterations;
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
      iterations: this.activeIterations,
    };
  }

  /**
   * Re-encrypts every stored secret with the current iteration count. Call right after a successful unlock.
   * Returns the new records to persist, or an empty list when nothing needs to change or when any record could
   * not be read (re-keying would lose it, so the vault is left exactly as it was).
   */
  async upgradeRecords(passphrase: string, records: EncryptedVaultRecord[]): Promise<EncryptedVaultRecord[]> {
    if (!this.unlockedKey || records.length === 0) return [];
    if (records.every((r) => (r.iterations ?? KDF_ITERATIONS_LEGACY) >= KDF_ITERATIONS)) return [];
    if (!records.every((r) => this.sessionSecrets.has(r.id))) return [];

    const fresh = await this.deriveKey(passphrase);
    const salt = fromBase64(fresh.saltB64);
    const upgraded: EncryptedVaultRecord[] = [];
    for (const rec of records) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const plain = new TextEncoder().encode(this.sessionSecrets.get(rec.id)!);
      const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, fresh.key, plain);
      upgraded.push({
        id: rec.id,
        saltB64: fresh.saltB64,
        ivB64: toBase64(iv),
        cipherB64: toBase64(new Uint8Array(cipher)),
        updatedAt: Date.now(),
        iterations: fresh.iterations,
      });
    }
    this.unlockedKey = fresh.key;
    this.activeSalt = salt;
    this.activeIterations = fresh.iterations;
    return upgraded;
  }

  async decryptSecret(record: EncryptedVaultRecord, passphrase?: string): Promise<string> {
    let key = this.unlockedKey;
    if (!key) {
      if (!passphrase) {
        throw new Error('Vault is locked. Enter your passphrase to unlock stored credentials.');
      }
      const derived = await this.deriveKey(passphrase, record.saltB64, record.iterations ?? KDF_ITERATIONS_LEGACY);
      key = derived.key;
    }

    const plaintext = await this.decryptWith(key, record);
    this.sessionSecrets.set(record.id, plaintext);
    return plaintext;
  }
}

export const credentialVault = new CredentialVault();
