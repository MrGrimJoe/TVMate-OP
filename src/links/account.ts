/** Reads a provider account out of whatever was pasted: a link, or the whole message a provider sent. */
export type PastedAccount =
  | { type: 'stalker'; url: string; mac: string }
  | { type: 'xtream'; url: string; username: string; password: string };

const URL_RE = /\bhttps?:\/\/[^\s"'<>|]+/i;
const HOST_RE = /\b(?:portal|host|server|url)\b[^\S\n]*[:=\-]+[^\S\n]*((?:[a-z0-9-]+\.)+[a-z0-9-]+(?::\d+)?(?:\/\S*)?)/i;
const MAC_RE = /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/i;

function field(text: string, names: string): string | undefined {
  return new RegExp(`(?:^|\\n)[^a-z0-9\\n]*(?:${names})[^\\S\\n]*[:=\\-]+[^\\S\\n]*(\\S+)`, 'i').exec(text)?.[1];
}

export function readAccount(text: string): PastedAccount | null {
  const host = HOST_RE.exec(text)?.[1];
  const raw = URL_RE.exec(text)?.[0] ?? (host && `http://${host}`);
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const mac = MAC_RE.exec(text)?.[0];
  if (mac) return { type: 'stalker', url: raw, mac: mac.replace(/-/g, ':').toUpperCase() };

  const username = u.searchParams.get('username') ?? field(text, 'user(?:\\s*name)?|login');
  const password = u.searchParams.get('password') ?? field(text, 'pass(?:\\s*word)?|pwd');
  if (!username || !password) return null;
  const path = u.pathname.replace(/\/(get|player_api|xmltv)\.php$/i, '').replace(/\/+$/, '');
  return { type: 'xtream', url: u.origin + path, username, password };
}
