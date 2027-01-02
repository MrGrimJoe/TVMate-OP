/**
 * Contract between the web app and a native wrapper (see docs/NATIVE.md).
 * A wrapper injects `window.tvmateNative`; in a plain browser it is absent and nothing here has any effect.
 */
export interface NativeBridge {
  postMessage(message: string): void;
  onmessage: ((event: { data: string }) => void) | null;
}

export interface NativePlayRequest {
  url: string;
  title: string;
  isLive: boolean;
  startSeconds?: number;
  /** A following episode exists, so the player offers it. */
  hasNext?: boolean;
  /** Online subtitle search is available for this title. */
  canSearch?: boolean;
}

declare global {
  interface Window {
    tvmateNative?: NativeBridge;
  }
}

type Reply = { id?: number; event?: string; ok?: boolean; data?: any; error?: string };

const pending = new Map<number, { resolve: (d: any) => void; reject: (e: Error) => void }>();
let nextId = 1;
let onBack: (() => void) | null = null;
let onZap: ((to: string) => void) | null = null;
/** Channel keys pressed in a native player that stays open. */
export function setZapHandler(handler: (to: string) => void): void {
  onZap = handler;
}
let onSubtitles: ((fileId?: number) => void) | null = null;
/** The native player asking for a subtitle search, or for one result of it. */
export function setSubtitleHandler(handler: (fileId?: number) => void): void {
  onSubtitles = handler;
}
export const sendToNativePlayer = (type: string, payload: object) => bridge()?.postMessage(JSON.stringify({ ...payload, type }));
/** Shows a message over the native player, which covers the web app. */
export const nativePlayerError = (text: string) => bridge()?.postMessage(JSON.stringify({ type: 'playerError', text }));

const bridge = (): NativeBridge | undefined => (typeof window === 'undefined' ? undefined : window.tvmateNative);

let nativeFetch = false;
let deviceLock = false;
/** The wrapper can ask for the screen lock, and the device has one set. */
export const nativeHasDeviceLock = (): boolean => deviceLock;
export const nativeDeviceAuth = (): Promise<boolean> => call<{ ok: boolean }>('deviceAuth').then((r) => r.ok, () => false);
/** True where requests leave through the wrapper, which may send headers a browser cannot. */
export const hasNativeFetch = (): boolean => nativeFetch;
export const hasNativeHost = (): boolean => Boolean(bridge());

function call<T>(type: string, payload: object = {}): Promise<T> {
  const b = bridge();
  if (!b) return Promise.reject(new Error('No native host'));
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    b.postMessage(JSON.stringify({ ...payload, id, type }));
  });
}

/** Resolves when the native player is closed. */
/** `zap` is set when a channel key closed the player: "next", "prev", "last" or a channel number. */
export const nativePlay = (request: NativePlayRequest) =>
  call<{ zap?: string; positionSeconds?: number; durationSeconds?: number } | undefined>('play', request);
/** iPhone and iPad only (see Shell.swift). */
export const nativeShare = (name: string, text: string) => sendToNativePlayer('share', { name, text });
export const nativeRecordings = () => sendToNativePlayer('recordings', {});
export const cloudPick = () => call<{ name: string }>('cloudPick');
export const cloudRead = () => call<{ text: string }>('cloudRead');
export const cloudWrite = (text: string) => call('cloudWrite', { text });
export const nativeDriveAuth = (clientId: string) => call<{ accessToken: string; expiresIn: number }>('driveAuth', { clientId });
export const nativeExit = () => bridge()?.postMessage(JSON.stringify({ type: 'exit' }));

/** Hides or shows the system bars; a WebView cannot do this itself. */
export const nativeImmersive = (on: boolean) => bridge()?.postMessage(JSON.stringify({ type: 'immersive', on }));
export const nativePip = () => bridge()?.postMessage(JSON.stringify({ type: 'pip' }));
/** The Android app is the only wrapper with system bars and picture-in-picture to manage. */
export const isAndroidHost = () => hasNativeHost() && /Android/i.test(navigator.userAgent);

/** The iPhone and iPad shell. Its web view, like Android's, cannot read subtitles inside a film file. */
export const isIosHost = () => typeof window !== 'undefined' && hasNativeHost() && 'webkit' in window;

// A plain loop: playlists run to tens of megabytes, where a per-byte callback is noticeably slow.
const decode = (b64: string) => {
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

/** Routes cross-origin requests through the wrapper, so CORS and plain-HTTP limits no longer apply. */
function installFetch(): void {
  const webFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (!/^https?:$/.test(url.protocol) || url.origin === window.location.origin) return webFetch(input, init);
    req.signal.throwIfAborted();
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.text();
    const aborted = new Promise<never>((_, reject) =>
      req.signal.addEventListener('abort', () => reject(req.signal.reason), { once: true })
    );
    const res = await Promise.race([
      call<{ status: number; headers: Record<string, string>; body: string; url: string }>('fetch', {
        url: req.url,
        method: req.method,
        // A Request silently drops Cookie and User-Agent, so the caller's own headers are added back.
        headers: { ...Object.fromEntries(req.headers), ...Object.fromEntries(new Headers(init?.headers)) },
        body,
      }),
      aborted,
    ]);
    const empty = [204, 205, 304].includes(res.status) || req.method === 'HEAD';
    const response = new Response(empty ? null : decode(res.body), { status: res.status, headers: res.headers });
    Object.defineProperty(response, 'url', { value: res.url });
    return response;
  };
}

/** The first 64 KB of an address, so endless live streams can be identified without downloading them. */
export async function nativePeek(url: string): Promise<Uint8Array | null> {
  if (!nativeFetch) return null;
  const res = await call<{ status: number; body: string }>('fetch', { url, method: 'GET', headers: {}, limit: 65536 });
  return res.status < 400 ? decode(res.body) : null;
}

export function setBackHandler(handler: () => void): void {
  onBack = handler;
}

/** Call once at startup. Returns what the wrapper says about the device. */
export async function initNativeHost(): Promise<{ isTv: boolean }> {
  const b = bridge();
  if (!b) return { isTv: false };
  b.onmessage = ({ data }) => {
    const msg = JSON.parse(data) as Reply;
    if (msg.event === 'back') return onBack?.();
    if (msg.event === 'zap') return onZap?.((msg as Reply & { to: string }).to);
    if (msg.event === 'subsearch') return onSubtitles?.();
    if (msg.event === 'subpick') return onSubtitles?.((msg as Reply & { fileId: number }).fileId);
    const waiter = msg.id === undefined ? undefined : pending.get(msg.id);
    if (!waiter) return;
    pending.delete(msg.id!);
    if (msg.ok) waiter.resolve(msg.data);
    else waiter.reject(new TypeError(msg.error || 'Native request failed'));
  };
  const info = await call<{ isTv: boolean; fetch?: boolean; deviceLock?: boolean }>('hello');
  deviceLock = info.deviceLock === true;
  nativeFetch = info.fetch !== false;
  if (nativeFetch) installFetch();
  return info;
}
