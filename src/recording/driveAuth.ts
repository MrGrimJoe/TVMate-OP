/**
 * Google sign-in for Drive, with no third-party script: a pop-up to Google's consent page that returns to
 * /oauth/google.html, which passes the result back. The access token lives in memory only and lasts about an
 * hour; nothing is written to disk. The person supplies their own OAuth client ID (see docs/RECORDING.md).
 */
import { isIosHost, nativeDriveAuth } from '../platform/host';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const CHANNEL = 'tvmate-oauth';

export interface DriveToken {
  accessToken: string;
  expiresAt: number;
  scope: string;
}

export class AuthError extends Error {
  constructor(message: string, readonly code: 'popup_blocked' | 'cancelled' | 'denied' | 'bad_response' | 'timeout' | 'no_client_id') {
    super(message);
    this.name = 'AuthError';
  }
}

export function redirectUri(origin: string = location.origin): string {
  // When the app is served from a sub-path (/play/ on the MIB Works site) the return page lives under it too.
  const base = import.meta.env.BASE_URL;
  const prefix = base.startsWith('/') ? base.replace(/\/$/, '') : '';
  return `${origin}${prefix}/oauth/google.html`;
}

export function buildAuthUrl(clientId: string, redirect: string, state: string): string {
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: 'token',
    scope: DRIVE_SCOPE,
    state,
    include_granted_scopes: 'true',
  });
  return `${AUTH_URL}?${p.toString()}`;
}

export function parseOAuthHash(hash: string, expectedState: string, now = Date.now()): DriveToken {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const error = p.get('error');
  if (error) {
    throw new AuthError(error === 'access_denied' ? 'Access was not granted.' : `Google returned an error: ${error}.`, 'denied');
  }
  if (p.get('state') !== expectedState) throw new AuthError('The sign-in response did not match this request.', 'bad_response');
  const accessToken = p.get('access_token');
  const expiresIn = Number(p.get('expires_in'));
  const scope = p.get('scope') ?? '';
  if (!accessToken || !Number.isFinite(expiresIn)) throw new AuthError('Google did not return an access token.', 'bad_response');
  if (!scope.split(' ').includes(DRIVE_SCOPE)) throw new AuthError('Drive file access was not granted. Connect again and tick the Drive permission.', 'denied');
  return { accessToken, expiresAt: now + expiresIn * 1000, scope };
}

type Listener = (token: DriveToken | null) => void;

export class DriveAuth {
  private token: DriveToken | null = null;
  private listeners = new Set<Listener>();

  /** The token if it is still good for at least a minute, otherwise null. */
  getToken(now = Date.now()): string | null {
    return this.token && this.token.expiresAt - 60_000 > now ? this.token.accessToken : null;
  }
  get expiresAt(): number | null {
    return this.token?.expiresAt ?? null;
  }
  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private set(t: DriveToken | null) {
    this.token = t;
    for (const l of this.listeners) l(t);
  }

  async connect(clientId: string): Promise<DriveToken> {
    const id = clientId.trim();
    if (!id) throw new AuthError('Enter your Google OAuth client ID first.', 'no_client_id');
    // Google refuses sign-in inside an app's web view, so the iPhone shell runs it in the system sheet.
    if (isIosHost()) {
      const r = await nativeDriveAuth(id);
      const t = { accessToken: r.accessToken, expiresAt: Date.now() + r.expiresIn * 1000, scope: DRIVE_SCOPE };
      this.set(t);
      return t;
    }
    const state = crypto.randomUUID();
    const popup = window.open(buildAuthUrl(id, redirectUri(), state), 'tvmate-google-auth', 'popup,width=520,height=700');
    if (!popup) throw new AuthError('The sign-in window was blocked. Allow pop-ups for this site and try again.', 'popup_blocked');

    const hash = await new Promise<string>((resolve, reject) => {
      let channel: BroadcastChannel | null = null;
      const finish = (fn: () => void) => {
        window.removeEventListener('message', onMessage);
        window.clearInterval(poll);
        window.clearTimeout(timeout);
        channel?.close();
        fn();
      };
      const onMessage = (e: MessageEvent) => {
        if (e.origin === location.origin && e.data?.type === 'tvmate-oauth' && typeof e.data.hash === 'string') finish(() => resolve(e.data.hash));
      };
      window.addEventListener('message', onMessage);
      try {
        channel = new BroadcastChannel(CHANNEL);
        channel.onmessage = (e) => {
          if (typeof e.data?.hash === 'string') finish(() => resolve(e.data.hash));
        };
      } catch {
        // postMessage alone is enough where BroadcastChannel is missing.
      }
      const poll = window.setInterval(() => {
        if (popup.closed) window.setTimeout(() => finish(() => reject(new AuthError('The sign-in window was closed.', 'cancelled'))), 800);
      }, 500);
      const timeout = window.setTimeout(() => finish(() => reject(new AuthError('Sign-in took too long.', 'timeout'))), 5 * 60_000);
    });

    const token = parseOAuthHash(hash, state);
    this.set(token);
    return token;
  }

  async disconnect(): Promise<void> {
    const t = this.token?.accessToken;
    this.set(null);
    if (t) {
      try {
        await fetch(`${REVOKE_URL}?token=${encodeURIComponent(t)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      } catch {
        // The token expires on its own within the hour.
      }
    }
  }
}
