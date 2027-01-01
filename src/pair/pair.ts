/** Phone login for a TV: the TV shows a code, the phone scans it and sends one connection, sealed with the code's key. */
import type { FavoriteItem, MediaSource } from '../types/media';

export interface PairCode { id: string; key: string }
export interface PairOffer { source: MediaSource; secret: string; favorites: FavoriteItem[]; parentalPinHash?: string }
export interface PairAck { ok: boolean; message: string }

const PREFIX = 'tvmate-pair';
const RELAY = ((import.meta.env.VITE_TVMATE_PAIR_URL as string | undefined) ?? '').replace(/\/+$/, '');

// Temporary route while no relay of our own is deployed: a free public one that needs no account. It only
// ever sees sealed text. Set VITE_TVMATE_PAIR_URL to use the Worker in relay/ instead.
const NTFY = ((import.meta.env.VITE_TVMATE_NTFY_URL as string | undefined) || 'https://ntfy.sh').replace(/\/+$/, '');

const hex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
const bytes = (h: string) => Uint8Array.from(h.match(/../g)!, (x) => parseInt(x, 16));

export const newPairCode = (): PairCode => ({ id: hex(16), key: hex(32) });
export const pairText = (c: PairCode) => `${PREFIX}:${c.id}:${c.key}`;
export function parsePairText(text: string): PairCode | null {
  const m = text.trim().match(/^tvmate-pair:([a-f0-9]{32}):([a-f0-9]{64})$/);
  return m ? { id: m[1], key: m[2] } : null;
}

const aes = (code: PairCode) => crypto.subtle.importKey('raw', bytes(code.key), 'AES-GCM', false, ['encrypt', 'decrypt']);
// The kind is authenticated, so an offer cannot be passed back as an answer.
const params = (iv: Uint8Array<ArrayBuffer>, kind: string) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(kind) });

export async function seal(code: PairCode, kind: 'offer' | 'ack', value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt(params(iv, kind), await aes(code), new TextEncoder().encode(JSON.stringify(value))));
  let out = '';
  for (const b of [...iv, ...sealed]) out += String.fromCharCode(b);
  return btoa(out);
}

export async function open<T>(code: PairCode, kind: 'offer' | 'ack', text: string): Promise<T> {
  const raw = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt(params(raw.slice(0, 12), kind), await aes(code), raw.slice(12));
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

/** ntfy refuses messages over 4096 bytes, so longer ones travel in numbered parts. */
const PART = 3900;
export function toParts(sealed: string, batch = hex(4)): string[] {
  const n = Math.max(1, Math.ceil(sealed.length / PART));
  return Array.from({ length: n }, (_, i) => `${batch}.${i}.${n}.${sealed.slice(i * PART, (i + 1) * PART)}`);
}

/** Collects parts in any order, repeats included. Returns the whole message once one batch is complete. */
export function partCollector(): (message: string) => string | null {
  const batches = new Map<string, Map<number, string>>();
  return (message) => {
    const m = message.match(/^([a-f0-9]+)\.(\d+)\.(\d+)\.(.+)$/);
    if (!m) return null;
    const [, batch, i, n, data] = m;
    if (Number(n) > 20 || Number(i) >= Number(n)) return null;
    const parts = batches.get(batch) ?? new Map<number, string>();
    batches.set(batch, parts.set(Number(i), data));
    return parts.size === Number(n) ? Array.from({ length: Number(n) }, (_, k) => parts.get(k)).join('') : null;
  };
}

const topic = (code: PairCode, kind: string) => `${NTFY}/tvm-${code.id}-${kind}`;

export async function send(code: PairCode, kind: 'offer' | 'ack', value: unknown): Promise<void> {
  const sealed = await seal(code, kind, value);
  if (!RELAY) {
    for (const part of toParts(sealed)) {
      const res = await fetch(`${topic(code, kind)}?firebase=no`, { method: 'POST', body: part });
      if (res.status === 429) throw new Error('The temporary pairing service is busy. Wait a few minutes and try again.');
      if (!res.ok) throw new Error('The pairing service did not accept the message.');
    }
    return;
  }
  const res = await fetch(`${RELAY}/pair/${code.id}/${kind}`, { method: 'PUT', body: sealed });
  if (res.status === 409) throw new Error('This code was already used. Show a new one on the TV.');
  if (res.status === 413) throw new Error('This connection is too large to send.');
  if (!res.ok) throw new Error('The pairing service did not accept the message.');
}

/**
 * The temporary route listens on one open stream, because ntfy.sh limits how often an address may ask.
 * since=all replays anything sent before the stream opened.
 */
function listen<T>(code: PairCode, kind: 'offer' | 'ack', signal: AbortSignal, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(null);
    const events = new EventSource(`${topic(code, kind)}/sse?since=all`);
    const collect = partCollector();
    const done = (value: T | null) => {
      clearTimeout(timer);
      events.close();
      resolve(value);
    };
    const timer = setTimeout(() => done(null), ms);
    signal.addEventListener('abort', () => done(null), { once: true });
    events.onmessage = (e) => {
      const whole = collect(String(JSON.parse(e.data).message ?? ''));
      // Anything not sealed with this code's key is ignored.
      if (whole) open<T>(code, kind, whole).then(done, () => {});
    };
  });
}

/** Waits for the other side. Null when time runs out or the wait is cancelled. */
export async function receive<T>(code: PairCode, kind: 'offer' | 'ack', signal: AbortSignal, ms: number, every = 2000): Promise<T | null> {
  if (!RELAY) return listen<T>(code, kind, signal, ms);
  const until = Date.now() + ms;
  while (!signal.aborted && Date.now() < until) {
    try {
      const res = await fetch(`${RELAY}/pair/${code.id}/${kind}`, { signal, cache: 'no-store' });
      if (res.status === 200) return await open<T>(code, kind, await res.text());
    } catch {
      // A dropped request is retried until time runs out.
    }
    await new Promise((r) => setTimeout(r, every));
  }
  return null;
}

/** What travels to the TV. Device-bound and per-phone fields stay behind. */
export function offerFor(source: MediaSource, secret: string, favorites: FavoriteItem[], parentalPinHash?: string): PairOffer {
  const { deviceSecret, secretRefId, hasEncryptedSecret, providerConnectionId, ...rest } = source;
  return {
    source: { ...rest, isDefault: false, profileIds: [], status: { state: 'idle' } },
    secret,
    parentalPinHash,
    favorites: favorites.filter((f) => f.sourceId === source.id).slice(0, 100),
  };
}
