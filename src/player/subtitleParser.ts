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

export function parseSubtitleContent(rawContent: string): SubtitleCue[] {
  const normalized = rawContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  if (/^Dialogue:/m.test(normalized)) return parseAss(normalized);

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;

    // Skip WEBVTT header or NOTE blocks
    if (lines[0].startsWith('WEBVTT') || lines[0].startsWith('NOTE') || lines[0].startsWith('STYLE')) {
      continue;
    }

    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) continue;

    const timeLine = lines[timeLineIdx];
    const [startRaw, endRawWithSettings] = timeLine.split('-->');
    if (!startRaw || !endRawWithSettings) continue;

    const endRaw = endRawWithSettings.trim().split(/\s+/)[0];
    const start = parseTimestampToSeconds(startRaw);
    const end = parseTimestampToSeconds(endRaw);
    if (end <= start) continue;

    const text = lines
      .slice(timeLineIdx + 1)
      .map((line) => sanitizeText(line.replace(/<[^>]+>/g, ''), 300))
      .filter(Boolean)
      .join('\n');

    if (text) {
      cues.push({ start, end, text });
    }
  }

  cues.sort((a, b) => a.start - b.start);
  return cues;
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
