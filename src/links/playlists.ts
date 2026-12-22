export interface PlaylistEntry {
  title: string;
  url: string;
}

export type PlaylistKind = 'pls' | 'xspf' | 'asx';

function decodeEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));
}

const MAX_ENTRIES = 20_000;

/** Winamp / Shoutcast .pls */
export function parsePls(text: string): PlaylistEntry[] {
  const files = new Map<number, string>();
  const titles = new Map<number, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(File|Title)(\d+)\s*=\s*(.*)$/i.exec(line);
    if (!m) continue;
    const n = Number(m[2]);
    (m[1].toLowerCase() === 'file' ? files : titles).set(n, m[3].trim());
  }
  return [...files.entries()]
    .sort((a, b) => a[0] - b[0])
    .slice(0, MAX_ENTRIES)
    .map(([n, url]) => ({ url, title: titles.get(n) || url }));
}

/** XSPF ("spiff"), used by VLC and many radio directories. */
export function parseXspf(text: string): PlaylistEntry[] {
  const out: PlaylistEntry[] = [];
  for (const track of text.matchAll(/<track\b[^>]*>([\s\S]*?)<\/track>/gi)) {
    const loc = /<location\b[^>]*>([\s\S]*?)<\/location>/i.exec(track[1]);
    if (!loc) continue;
    const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(track[1]);
    const url = decodeEntities(loc[1]).trim();
    out.push({ url, title: title ? decodeEntities(title[1]).trim() || url : url });
    if (out.length >= MAX_ENTRIES) break;
  }
  return out;
}

/** Windows Media .asx */
export function parseAsx(text: string): PlaylistEntry[] {
  const out: PlaylistEntry[] = [];
  for (const entry of text.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)) {
    const ref = /<ref\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i.exec(entry[1]);
    if (!ref) continue;
    const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(entry[1]);
    const url = decodeEntities(ref[1]).trim();
    out.push({ url, title: title ? decodeEntities(title[1]).trim() || url : url });
    if (out.length >= MAX_ENTRIES) break;
  }
  return out;
}

export function parsePlaylist(kind: PlaylistKind, text: string): PlaylistEntry[] {
  const raw = kind === 'pls' ? parsePls(text) : kind === 'xspf' ? parseXspf(text) : parseAsx(text);
  // Only web-reachable addresses are useful here; anything else (relative paths, file:) is dropped.
  return raw.filter((e) => /^(https?|rtsp|rtmp|srt):\/\//i.test(e.url));
}

/** Converts entries to M3U so the existing playlist import handles them. */
export function entriesToM3u(entries: PlaylistEntry[], group = 'Imported'): string {
  const lines = ['#EXTM3U'];
  entries.forEach((e, i) => {
    const name = e.title.replace(/[\r\n,]+/g, ' ').trim() || `Item ${i + 1}`;
    lines.push(`#EXTINF:-1 group-title="${group.replace(/"/g, "'")}",${name}`);
    lines.push(e.url);
  });
  return lines.join('\n') + '\n';
}
