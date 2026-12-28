import { sanitizeText } from '../security/cryptoVault';

/** A short, safe summary of a reply that was not portal data. */
export function describeReply(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return 'empty reply';
  const title = /<title[^>]*>([^<]*)/i.exec(trimmed)?.[1];
  if (/^<|<html/i.test(trimmed)) return `web page${title?.trim() ? ` "${sanitizeText(title.trim(), 60)}"` : ''}`;
  return `text "${sanitizeText(trimmed, 60)}"`;
}

/**
 * JSON from a provider panel. Many are PHP and print a warning or a byte-order mark ahead of the data,
 * which is still a usable reply.
 */
export function parsePortalJson(text: string): unknown {
  const clean = text.replace(/^\uFEFF/, '').trim();
  try {
    return JSON.parse(clean);
  } catch (err) {
    // Only PHP's own notices are skipped; a web page that merely contains braces is still an error.
    const start = /^(<br\s*\/?>|<b>|Warning|Notice|Deprecated|PHP )/i.test(clean) ? clean.search(/[{[]["{[\]}]/) : -1;
    if (start < 0) throw err;
    return JSON.parse(clean.slice(start));
  }
}
