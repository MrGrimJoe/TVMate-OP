import { sanitizeText } from '../security/cryptoVault';
import type { EpgProgram } from '../types/media';

export interface XmltvParseResult {
  programs: EpgProgram[];
  channelDisplayMap: Record<string, string>;
  totalParsed: number;
}

/**
 * Parses XMLTV timestamps like:
 * 20261218143000 +0000
 * 20261218143000 -0500
 * 20261218143000
 */
export function parseXmltvTimestamp(raw: string): number | null {
  const cleaned = raw.trim();
  const match = cleaned.match(
    /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-]\d{4}))?/
  );
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const min = Number(match[5]);
  const sec = Number(match[6]);
  const tz = match[7];

  let utcMs = Date.UTC(year, month, day, hour, min, sec);

  if (tz) {
    const sign = tz[0] === '-' ? -1 : 1;
    const tzHours = Number(tz.slice(1, 3));
    const tzMins = Number(tz.slice(3, 5));
    const offsetMs = sign * (tzHours * 60 + tzMins) * 60 * 1000;
    utcMs -= offsetMs;
  }

  return utcMs;
}

export function parseXmltv(xmlText: string, sourceId: string): XmltvParseResult {
  if (!xmlText || typeof xmlText !== 'string') {
    throw new Error('XMLTV payload is empty.');
  }

  const trimmed = xmlText.trim();
  if (!trimmed.startsWith('<')) {
    throw new Error('Response is not valid XMLTV data.');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, 'application/xml');
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('XMLTV document could not be parsed: malformed XML.');
  }

  const channelDisplayMap: Record<string, string> = {};
  const channelNodes = doc.getElementsByTagName('channel');
  for (let i = 0; i < channelNodes.length; i++) {
    const node = channelNodes[i];
    const id = sanitizeText(node.getAttribute('id') || '', 120);
    const displayNameNode = node.getElementsByTagName('display-name')[0];
    const displayName = sanitizeText(displayNameNode?.textContent || '', 160);
    if (id && displayName) {
      channelDisplayMap[id] = displayName;
    }
  }

  const now = Date.now();
  const windowStart = now - 6 * 60 * 60 * 1000; // keep last 6 hours
  const windowEnd = now + 72 * 60 * 60 * 1000; // and next 72 hours

  const programs: EpgProgram[] = [];
  const progNodes = doc.getElementsByTagName('programme');

  for (let i = 0; i < progNodes.length; i++) {
    const node = progNodes[i];
    const channelEpgId = sanitizeText(node.getAttribute('channel') || '', 120);
    const startRaw = node.getAttribute('start') || '';
    const stopRaw = node.getAttribute('stop') || '';
    const start = parseXmltvTimestamp(startRaw);
    const end = parseXmltvTimestamp(stopRaw);

    if (!channelEpgId || start === null || end === null || end <= start) {
      continue;
    }

    // Filter out ancient or overly distant programs to keep IndexedDB fast
    if (end < windowStart || start > windowEnd) {
      continue;
    }

    const titleNode = node.getElementsByTagName('title')[0];
    const descNode = node.getElementsByTagName('desc')[0];
    const catNode = node.getElementsByTagName('category')[0];

    const title = sanitizeText(titleNode?.textContent || 'Untitled Program', 200);
    const description = sanitizeText(descNode?.textContent || '', 600) || undefined;
    const category = sanitizeText(catNode?.textContent || '', 80) || undefined;

    programs.push({
      id: `${sourceId}_${channelEpgId}_${start}`,
      sourceId,
      channelEpgId,
      title,
      description,
      category,
      start,
      end,
    });
  }

  programs.sort((a, b) => a.start - b.start);

  return {
    programs,
    channelDisplayMap,
    totalParsed: progNodes.length,
  };
}
