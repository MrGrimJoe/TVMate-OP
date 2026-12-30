import { hasNativeHost } from '../platform/host';
import { parseKodiLicense } from '../player/drm';
import { sanitizeText, sanitizeUrl } from '../security/cryptoVault';
import type { Channel, DrmConfig, MediaFormat, VodItem } from '../types/media';

export interface M3uParseResult {
  channels: Channel[];
  vod: VodItem[];
  detectedEpgUrls: string[];
  warnings: string[];
  totalEntries: number;
}

const MAX_PLAYLIST_BYTES = 80 * 1024 * 1024; // matches the download limit; lists with movies are large
const VOD_EXTENSION_RE = /\.(mp4|mkv|avi|mov|m4v|webm|wmv|flv|mpg|mpeg)(\?.*)?$/i;
// Xtream-style panels file movies under /movie/user/pass/id, sometimes with no useful extension.
const VOD_PATH_RE = /\/movie\/[^/]+\/[^/]+\/\d+(\.\w+)?(\?.*)?$/i;

function parseAttributes(rawHeader: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(rawHeader)) !== null) {
    attrs[match[1].toLowerCase()] = sanitizeText(match[2], 512);
  }
  return attrs;
}

/** Index of the first comma that is not inside a quoted attribute value, or -1. */
function findTitleComma(line: string): number {
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ',' && !inQuotes) return i;
  }
  return -1;
}

function inferFormatHint(url: string): MediaFormat {
  const lower = url.toLowerCase();
  if (lower.includes('.m3u8')) return 'hls';
  if (lower.includes('.mpd')) return 'dash';
  if (lower.includes('.mp4') || lower.includes('.m4v')) return 'mp4';
  if (lower.includes('.webm')) return 'webm';
  if (lower.includes('.mp3')) return 'mp3';
  if (lower.includes('.aac')) return 'aac';
  if (lower.includes('.wav')) return 'wav';
  if (lower.startsWith('rtsp://') || lower.startsWith('rtsps://')) return 'rtsp';
  return 'unknown';
}

export function isHlsMediaManifest(content: string): boolean {
  // An HLS media/master manifest uses #EXT-X-STREAM-INF, #EXTINF with segment duration & #EXT-X-TARGETDURATION
  return (
    /#EXT-X-TARGETDURATION/i.test(content) ||
    /#EXT-X-STREAM-INF/i.test(content) ||
    /#EXT-X-MEDIA-SEQUENCE/i.test(content)
  );
}

export function parseM3uPlaylist(
  content: string,
  sourceId: string,
  keepHeaders: boolean = hasNativeHost()
): M3uParseResult {
  if (!content || typeof content !== 'string') {
    throw new Error('Playlist content is empty.');
  }

  if (content.length > MAX_PLAYLIST_BYTES) {
    throw new Error('Playlist exceeds the 80 MB browser safety threshold.');
  }

  const trimmed = content.trim();
  if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
    throw new Error('The URL returned an HTML webpage instead of an M3U playlist.');
  }

  if (isHlsMediaManifest(trimmed)) {
    throw new Error(
      'This file is an HLS (.m3u8) media manifest for a single stream, not an IPTV channel playlist. Add it as a Direct Media Link instead.'
    );
  }

  const lines = trimmed.split(/\r?\n/);
  const channels: Channel[] = [];
  const vod: VodItem[] = [];
  const detectedEpgUrls: string[] = [];
  const warnings: string[] = [];

  let pendingMeta: {
    name: string;
    attrs: Record<string, string>;
    groupOverride?: string;
  } | null = null;

  // #KODIPROP lines can appear before or after #EXTINF, so they are collected separately.
  let pendingKodi: Record<string, string> = {};
  let pendingHeaders: string[] = [];
  let drmWarnings = 0;
  let drmEntries = 0;

  let channelCounter = 1;
  let invalidUrlCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTM3U')) {
      const headerAttrs = parseAttributes(line);
      const epgAttr = headerAttrs['url-tvg'] || headerAttrs['x-tvg-url'];
      if (epgAttr) {
        for (const candidate of epgAttr.split(',')) {
          const check = sanitizeUrl(candidate.trim());
          if (check.valid) detectedEpgUrls.push(check.url);
        }
      }
      continue;
    }

    if (line.startsWith('#EXTINF:')) {
      const body = line.slice(8);
      // Duration comes first ("-1 tvg-id=..."), then attributes, then ",Title". Commas inside
      // quoted attributes (group-title="News, Sports") are not the title separator.
      const commaIdx = findTitleComma(body);
      const metaPart = commaIdx !== -1 ? body.slice(0, commaIdx) : body;
      const titlePart = commaIdx !== -1 ? body.slice(commaIdx + 1) : '';
      const attrs = parseAttributes(metaPart);
      const name = sanitizeText(titlePart || attrs['tvg-name'] || `Channel ${channelCounter}`, 160);
      pendingMeta = { name, attrs };
      continue;
    }

    if (line.startsWith('#EXTGRP:')) {
      if (pendingMeta) {
        pendingMeta.groupOverride = sanitizeText(line.slice(8), 100);
      }
      continue;
    }

    if (line.startsWith('#KODIPROP:')) {
      const prop = line.slice(10);
      const eq = prop.indexOf('=');
      if (eq > 0) {
        pendingKodi[prop.slice(0, eq).trim().toLowerCase()] = prop.slice(eq + 1).trim();
      }
      continue;
    }

    if (line.startsWith('#EXTVLCOPT:')) {
      const m = /^#EXTVLCOPT:http-(user-agent|referrer)=(.+)$/i.exec(line);
      if (m) pendingHeaders.push(`${m[1].toLowerCase() === 'referrer' ? 'Referer' : 'User-Agent'}=${encodeURIComponent(m[2].trim())}`);
      continue;
    }

    if (line.startsWith('#')) {
      // Safely ignore #EXTVLCOPT / comments without executing anything
      continue;
    }

    // Stream URL line
    const urlCheck = sanitizeUrl(line);
    if (!urlCheck.valid) {
      invalidUrlCount++;
      pendingMeta = null;
      continue;
    }

    // Resolve DRM from #KODIPROP license properties (Widevine / PlayReady / ClearKey / FairPlay).
    let drm: DrmConfig[] | undefined;
    const kodiType = pendingKodi['inputstream.adaptive.license_type'];
    if (kodiType) {
      const parsedDrm = parseKodiLicense(kodiType, pendingKodi['inputstream.adaptive.license_key']);
      if (parsedDrm.config) {
        drm = [parsedDrm.config];
        drmEntries++;
      } else if (parsedDrm.warning) {
        drmWarnings++;
        if (drmWarnings <= 3) warnings.push(parsedDrm.warning);
      }
    }
    pendingKodi = {};
    // Only a native wrapper can send these headers; it reads them from a "url|Name=value" suffix.
    if (keepHeaders && pendingHeaders.length && !drm && !urlCheck.url.includes('|')) {
      urlCheck.url += `|${pendingHeaders.join('&')}`;
    }
    pendingHeaders = [];

    const attrs = pendingMeta?.attrs || {};
    const group =
      sanitizeText(
        pendingMeta?.groupOverride || attrs['group-title'] || 'General',
        100
      ) || 'General';
    const title = pendingMeta?.name || `Stream ${channelCounter}`;
    const logoCheck = attrs['tvg-logo'] ? sanitizeUrl(attrs['tvg-logo']) : null;
    const logo = logoCheck?.valid ? logoCheck.url : undefined;
    const epgId = attrs['tvg-id'] || attrs['tvg-name'] || undefined;

    // Only entries that look like single files are treated as VOD; a "Movies" group of live
    // streams (common in IPTV lists) must stay in Live TV.
    const address = urlCheck.url.split('|')[0];
    const isVodEntry = VOD_EXTENSION_RE.test(address) || VOD_PATH_RE.test(address);

    if (isVodEntry) {
      vod.push({
        id: `${sourceId}_vod_${vod.length + 1}`,
        sourceId,
        title,
        streamUrl: urlCheck.url,
        formatHint: inferFormatHint(urlCheck.url),
        poster: logo,
        category: group,
        addedAt: Date.now(),
        ...(drm ? { drm } : {}),
      });
    } else {
      const catchupAttr = attrs['catchup']?.toLowerCase();
      const catchupDays = Number.parseInt(attrs['catchup-days'] || '0', 10);
      const supportsCatchup = Boolean(catchupAttr && catchupAttr !== 'none');

      const providedNumber = Number.parseInt(attrs['tvg-chno'] || attrs['channel-number'] || '', 10);
      const hasProvidedNumber = Number.isFinite(providedNumber) && providedNumber > 0;

      channels.push({
        id: `${sourceId}_ch_${channelCounter}`,
        sourceId,
        number: hasProvidedNumber ? providedNumber : channelCounter,
        order: channelCounter,
        numberFromSource: hasProvidedNumber,
        name: title,
        streamUrl: urlCheck.url,
        formatHint: inferFormatHint(urlCheck.url),
        logo,
        group,
        epgId,
        supportsCatchup,
        catchupMode: supportsCatchup ? catchupAttr : undefined,
        catchupDays: Number.isFinite(catchupDays) && catchupDays > 0 ? catchupDays : undefined,
        catchupTemplate: attrs['catchup-source'] || undefined,
        ...(drm ? { drm } : {}),
      });
      channelCounter++;
    }

    pendingMeta = null;
  }

  if (drmWarnings > 3) {
    warnings.push(`${drmWarnings - 3} more entries had DRM settings that could not be used.`);
  }
  if (drmEntries > 0) {
    warnings.push(
      `${drmEntries} protected stream${drmEntries === 1 ? '' : 's'} found. They play only when this browser supports the required DRM system.`
    );
  }

  if (invalidUrlCount > 0) {
    warnings.push(`Skipped ${invalidUrlCount} entries with unsupported or invalid URLs.`);
  }

  if (channels.length === 0 && vod.length === 0) {
    throw new Error('No valid playable streams were found in this M3U playlist.');
  }

  return {
    channels,
    vod,
    detectedEpgUrls,
    warnings,
    totalEntries: channels.length + vod.length,
  };
}
