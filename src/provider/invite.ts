/**
 * Invitation link handling. Kept dependency-free and tiny because main.tsx runs it before React mounts.
 *
 * Opening a link only ever reads the token out of the URL. It never contacts a server, so mail scanners and
 * link previews can never consume an invitation (that only happens on an explicit Accept).
 */

const PENDING_KEY = 'tvmate.pendingInvitation';
const PENDING_TTL_MS = 24 * 60 * 60 * 1000;

/** Shape check only. Whether a token is valid is decided by the backend. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,128}$/;

export function isPlausibleToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

/**
 * Accepts https://<any host>/i/<token>, /i/<token>, #invite=<token> or a bare token.
 * The host is ignored on purpose: the app only ever talks to its own configured API.
 */
export function extractInvitationToken(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  if (isPlausibleToken(text)) return text;

  let path = text;
  let hash = '';
  try {
    const url = new URL(text, 'https://invite.invalid');
    path = url.pathname;
    hash = url.hash;
  } catch {
    return null;
  }

  // The optional /play prefix is the sub-path the MIB Works site serves the app from.
  const fromPath = /^(?:\/play)?\/i\/([A-Za-z0-9_-]+)\/?$/.exec(path);
  if (fromPath && isPlausibleToken(fromPath[1])) return fromPath[1];

  const fromHash = /^#invite=([A-Za-z0-9_-]+)$/.exec(hash);
  if (fromHash && isPlausibleToken(fromHash[1])) return fromHash[1];

  return null;
}

interface PendingRecord {
  token: string;
  at: number;
}

export function savePendingInvitation(token: string, now = Date.now()): void {
  try {
    const record: PendingRecord = { token, at: now };
    localStorage.setItem(PENDING_KEY, JSON.stringify(record));
  } catch {
    // Storage can be unavailable (private mode); the in-memory flow still works.
  }
}

export function readPendingInvitation(now = Date.now()): string | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const record = JSON.parse(raw) as PendingRecord;
    if (!record || typeof record.token !== 'string' || typeof record.at !== 'number') {
      clearPendingInvitation();
      return null;
    }
    if (now - record.at > PENDING_TTL_MS || !isPlausibleToken(record.token)) {
      clearPendingInvitation();
      return null;
    }
    return record.token;
  } catch {
    return null;
  }
}

export function clearPendingInvitation(): void {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    // ignore
  }
}

/**
 * Run once at startup. If the page was opened from an invitation link, stash the token and scrub it from the
 * address bar, history and referrer surface so it is not shared by accident.
 */
export function captureInvitationFromLocation(): boolean {
  if (typeof window === 'undefined') return false;
  const token = extractInvitationToken(window.location.pathname + window.location.hash);
  if (!token) return false;
  savePendingInvitation(token);
  try {
    // Back to the app's own root (/ normally, /play/ when hosted under the MIB Works site).
    window.history.replaceState(null, '', import.meta.env.BASE_URL.startsWith('/') ? import.meta.env.BASE_URL : '/');
  } catch {
    // ignore
  }
  return true;
}
