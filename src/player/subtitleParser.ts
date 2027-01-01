import { sanitizeText } from '../security/cryptoVault';

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

function parseTimestampToSeconds(ts: string): number {
  const cleaned = ts.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]) || 0;
    const m = Number(parts[1]) || 0;
    const s = Number(parts[2]) || 0;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const m = Number(parts[0]) || 0;
    const s = Number(parts[1]) || 0;
    return m * 60 + s;
  }
  return Number(cleaned) || 0;
}

const TIMING = /^((?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d+)?)\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d+)?)/;
/** No real caption is longer than this; more lines mean the file is broken. */
const MAX_CUE_LINES = 4;

/**
 * SRT and WebVTT, read line by line. A new timing line always starts a new cue, so files with
 * doubled line ends or "blank" lines that hold spaces cannot pile the whole film into one caption.
 */
export function parseSubtitleContent(rawContent: string): SubtitleCue[] {
  const normalized = rawContent.replace(/^\uFEFF/, '').replace(/\r+\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];
  if (/^Dialogue:/m.test(normalized)) return parseAss(normalized);

  const cues: SubtitleCue[] = [];
  let open: { start: number; end: number; lines: string[] } | null = null;
  let skipping = false;
  const close = () => {
    if (open && open.end > open.start && open.lines.length) {
      cues.push({ start: open.start, end: open.end, text: open.lines.slice(0, MAX_CUE_LINES).join('\n') });
    }
    open = null;
  };

  for (const raw of normalized.split('\n')) {
    const line = raw.trim();
    const timing = TIMING.exec(line);
    if (timing) {
      // With no blank line between cues, the number of this cue was read as text of the last one.
      if (open && /^\d+$/.test(open.lines[open.lines.length - 1] ?? '')) open.lines.pop();
      close();
      skipping = false;
      open = { start: parseTimestampToSeconds(timing[1]), end: parseTimestampToSeconds(timing[2]), lines: [] };
    } else if (!line) {
      // A double-spaced file has a blank line between the timing and the words.
      if (open?.lines.length) close();
      skipping = false;
    } else if (/^(NOTE|STYLE|REGION)\b/.test(line) && !open) {
      skipping = true;
    } else if (open && !skipping) {
      const text = sanitizeText(line.replace(/<[^>]+>|\{\\[^}]*\}/g, ''), 300);
      if (text) open.lines.push(text);
    }
  }
  close();

  return cues.sort((a, b) => a.start - b.start);
}

/** Rewrites parsed cues as plain SRT, so every player gets a well-formed file. */
export function toSrt(cues: SubtitleCue[]): string {
  const stamp = (t: number) => {
    const ms = Math.max(0, Math.round(t * 1000));
    const pad = (n: number, w = 2) => String(n).padStart(w, '0');
    return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
  };
  return cues.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n');
}

export function findActiveCueText(
  cues: SubtitleCue[],
  currentTimeSeconds: number,
  offsetSeconds: number
): string {
  if (cues.length === 0) return '';
  const targetTime = currentTimeSeconds - offsetSeconds;
  const active: string[] = [];
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    if (targetTime >= cue.start && targetTime <= cue.end) {
      active.push(cue.text);
    } else if (cue.start > targetTime) {
      break;
    }
  }
  return active.join('\n');
}

/** SubStation Alpha (.ass, .ssa): the words and times; fonts and positioning are dropped. */
function parseAss(content: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  for (const line of content.split('\n')) {
    if (!line.startsWith('Dialogue:')) continue;
    // Nine fields come before the text, which may itself contain commas.
    const fields = line.slice(9).split(',');
    const start = parseTimestampToSeconds(fields[1] ?? '');
    const end = parseTimestampToSeconds(fields[2] ?? '');
    const text = fields
      .slice(9)
      .join(',')
      .replace(/\{[^}]*\}/g, '')
      .split(/\\[Nn]/)
      .map((part) => sanitizeText(part, 300))
      .filter(Boolean)
      .join('\n');
    if (end > start && text) cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

/** Many subtitle files are not UTF-8; Arabic and Urdu ones are often Windows-1256. */
export function decodeSubtitle(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Arabic script is mostly high bytes; accented Latin text has only a few.
    let high = 0;
    let latin = 0;
    for (const b of bytes) {
      if (b >= 0xc0) high++;
      else if ((b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a)) latin++;
    }
    return new TextDecoder(high > latin ? 'windows-1256' : 'windows-1252').decode(bytes);
  }
}
