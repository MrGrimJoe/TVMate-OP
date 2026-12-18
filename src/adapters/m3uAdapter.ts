import { sanitizeText, sanitizeUrl } from '../security/cryptoVault';
import type { Channel, MediaFormat, VodItem } from '../types/media';

export interface M3uParseResult {
  channels: Channel[];
  vod: VodItem[];
  detectedEpgUrls: string[];
  warnings: string[];
  totalEntries: number;
}

const MAX_PLAYLIST_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
const VOD_EXTENSION_RE = /\.(mp4|mkv|avi|mov|m4v|webm)(\?.*)?$/i;

function parseAttributes(rawHeader: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(rawHeader)) !== null) {
    attrs[match[1].toLowerCase()] = sanitizeText(match[2], 512);
  }
  return attrs;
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
  sourceId: string
): M3uParseResult {
  if (!content || typeof content !== 'string') {
    throw new Error('Playlist content is empty.');
  }

  if (content.length > MAX_PLAYLIST_BYTES) {
    throw new Error('Playlist exceeds the 25 MB browser safety threshold.');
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
      const commaIdx = line.lastIndexOf(',');
      const metaPart = commaIdx !== -1 ? line.slice(8, commaIdx) : line.slice(8);
      const titlePart = commaIdx !== -1 ? line.slice(commaIdx + 1) : '';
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

    const isVodEntry =
      VOD_EXTENSION_RE.test(urlCheck.url) ||
      /\b(vod|movies?|films?|cinema)\b/i.test(group);

    if (isVodEntry && VOD_EXTENSION_RE.test(urlCheck.url)) {
      vod.push({
        id: `${sourceId}_vod_${vod.length + 1}`,
        sourceId,
        title,
        streamUrl: urlCheck.url,
        formatHint: inferFormatHint(urlCheck.url),
        poster: logo,
        category: group,
        addedAt: Date.now(),
      });
    } else {
      const catchupAttr = attrs['catchup']?.toLowerCase();
      const catchupDays = Number.parseInt(attrs['catchup-days'] || '0', 10);
      const supportsCatchup = Boolean(catchupAttr && catchupAttr !== 'none');

      channels.push({
        id: `${sourceId}_ch_${channelCounter}`,
        sourceId,
        number: channelCounter,
        name: title,
        streamUrl: urlCheck.url,
        formatHint: inferFormatHint(urlCheck.url),
        logo,
        group,
        epgId,
        supportsCatchup,
        catchupDays: Number.isFinite(catchupDays) && catchupDays > 0 ? catchupDays : undefined,
        catchupTemplate: attrs['catchup-source'] || undefined,
      });
      channelCounter++;
    }

    pendingMeta = null;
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
