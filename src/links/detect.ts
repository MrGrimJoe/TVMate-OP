import { tokenAdapterRegistry } from '../adapters/tokenAdapter';
import { classifyMediaUrl, getFormatLabel } from '../media/urlClassifier';
import { extractInvitationToken } from '../provider/invite';
import { redactUrl } from '../security/cryptoVault';
import type { MediaFormat } from '../types/media';
import { isMixedContent } from '../net/diagnose';
import { hasNativeFetch } from '../platform/host';
import { matchCameraPreset, matchCloudBrand } from './cameraPresets';
import { matchEmbed } from './embeds';
import { rewriteKnownHost } from './rewrites';
import type { LinkDetection, Recordability, Requirement } from './types';

export interface DetectContext {
  /** Host name of the page, for Twitch's `parent` check. */
  pageHost?: string;
  /** Protocol of the page, for the mixed-content warning. Defaults to the real one. */
  pageProtocol?: string;
}

const LIVE_FORMATS: ReadonlySet<MediaFormat> = new Set<MediaFormat>([
  'webrtc', 'mjpeg', 'snapshot', 'rtsp', 'rtp', 'udp', 'rtmp', 'srt', 'mpegts', 'flv',
]);
const AUDIO_FORMATS: ReadonlySet<MediaFormat> = new Set<MediaFormat>(['mp3', 'aac', 'wav', 'opus', 'flac']);
const GATEWAY_FORMATS: ReadonlySet<MediaFormat> = new Set<MediaFormat>(['rtsp', 'rtp', 'udp', 'rtmp', 'srt']);

const ENGINE_BY_FORMAT: Partial<Record<MediaFormat, string>> = {
  hls: 'hls.js (or the browser\u2019s own HLS)',
  dash: 'dash.js',
  mp4: 'The browser\u2019s video player',
  webm: 'The browser\u2019s video player',
  mkv: 'The browser\u2019s video player',
  mp3: 'The browser\u2019s audio player',
  aac: 'The browser\u2019s audio player',
  wav: 'The browser\u2019s audio player',
  opus: 'The browser\u2019s audio player',
  flac: 'The browser\u2019s audio player',
  mpegts: 'mpegts.js',
  flv: 'mpegts.js',
  webrtc: 'WebRTC (WHEP)',
  mjpeg: 'Live image stream',
  snapshot: 'Refreshing still image',
};

/** Adds a scheme to things like `192.168.1.20:8080/video` that people copy from camera apps. */
export function normaliseTypedAddress(raw: string): { text: string; assumedHttp: boolean } {
  const text = raw.trim();
  if (!text || /^[a-z][a-z0-9+.-]*:\/\//i.test(text) || /^[a-z][a-z0-9+.-]*:[^/\d]/i.test(text)) return { text, assumedHttp: false };
  if (/^(\d{1,3}(\.\d{1,3}){3}|localhost|[\w-]+(\.[\w-]+)+)(:\d+)?([/?#].*)?$/i.test(text)) {
    return { text: `http://${text}`, assumedHttp: true };
  }
  return { text, assumedHttp: false };
}

/** The Android and desktop apps have their own player for these, so no gateway is involved. */
const needsGatewayFor = (format: MediaFormat) =>
  GATEWAY_FORMATS.has(format) && !hasNativeFetch() && !(format === 'rtsp' && hasSamsungPlayer());
const hasSamsungPlayer = () => typeof window !== 'undefined' && Boolean((window as any).webapis?.avplay);

function recordability(
  family: LinkDetection['family'],
  format: MediaFormat,
  hasDrm = false
): { recordable: Recordability; reason: string } {
  if (hasDrm) return { recordable: 'no', reason: 'Protected (DRM) video cannot be recorded.' };
  if (family === 'embed') return { recordable: 'no', reason: 'Embedded players belong to the other site, so TVmate cannot capture them.' };
  if (['playlist', 'guide', 'provider', 'invitation', 'token', 'unknown'].includes(family)) return { recordable: 'no', reason: 'Nothing to record.' };
  if (GATEWAY_FORMATS.has(format) && hasNativeFetch()) return { recordable: 'no', reason: 'Plays in the built-in player, which cannot record.' };
  if (GATEWAY_FORMATS.has(format)) return { recordable: 'maybe', reason: 'Recordable once a gateway turns it into HLS or WebRTC.' };
  if (format === 'mjpeg' || format === 'snapshot') {
    return { recordable: 'maybe', reason: 'Recordable only if the camera sends CORS headers; browsers will not let a page capture an image from a site that does not.' };
  }
  return { recordable: 'yes', reason: 'Plays in the browser, so it can be recorded while the app is open.' };
}

function hasCreds(u: URL): boolean {
  if (u.username || u.password) return true;
  for (const k of u.searchParams.keys()) if (/^(pass(word)?|pwd|token|auth|key|sig|secret|user(name)?)$/i.test(k)) return true;
  return /\/(live|movie|series|timeshift)\/[^/]+\/[^/]+\//i.test(u.pathname);
}

function blank(input: string): LinkDetection {
  return {
    input,
    url: '',
    valid: false,
    family: 'unknown',
    action: 'choose',
    format: 'unknown',
    title: 'Not a link yet',
    summary: '',
    engine: '',
    confidence: 'low',
    requirements: [],
    recordable: 'no',
    recordableReason: '',
    isLive: false,
    requiresAuth: false,
    hasCredentials: false,
  };
}

export function detectLink(rawInput: string, ctx: DetectContext = {}): LinkDetection {
  const pageHost = ctx.pageHost ?? (typeof location !== 'undefined' ? location.hostname : 'localhost');
  const input = rawInput.trim();
  const out = blank(input);
  if (!input) return out;

  // 1. Things that are not addresses at all.
  if (extractInvitationToken(input)) {
    return {
      ...out,
      url: input,
      valid: true,
      family: 'invitation',
      action: 'open_invitation',
      title: 'Provider invitation',
      summary: 'Shows what the provider wants to share and asks you to confirm. Nothing is sent until you do.',
      engine: 'Invitation sheet',
      confidence: 'high',
    };
  }
  const token = tokenAdapterRegistry.findAdapter(input);
  if (token) {
    return {
      ...out,
      url: input,
      valid: true,
      family: 'token',
      action: 'open_token',
      title: token.name,
      summary: 'Resolved by a provider adapter into a playable address.',
      engine: token.name,
      confidence: 'high',
      recordable: 'maybe',
      recordableReason: 'Depends on what the adapter resolves to.',
    };
  }

  // 2. Address clean-up.
  const typed = normaliseTypedAddress(input);
  let working = typed.text;
  const requirements: Requirement[] = [];
  if (typed.assumedHttp) {
    requirements.push({ level: 'info', text: 'No scheme was typed, so http:// was assumed. This is how camera apps usually show their address.' });
  }

  let parsed: URL;
  try {
    parsed = new URL(working);
  } catch {
    return { ...out, error: 'Enter a complete address, for example https://example.com/stream.m3u8 or rtsp://192.168.1.60/stream1.' };
  }

  // 3. Share pages that are not the file.
  let rewrite: LinkDetection['rewrite'];
  const rw = rewriteKnownHost(parsed);
  if (rw) {
    rewrite = { from: redactUrl(working), to: redactUrl(rw.url), reason: rw.reason };
    if (rw.caution) requirements.push({ level: 'warning', text: rw.caution });
    working = rw.url;
    parsed = new URL(working);
  }

  const sanitizedProbe = classifyMediaUrl(working);
  if (!sanitizedProbe.isValid) {
    return { ...out, error: sanitizedProbe.validationError || 'This address cannot be used.' };
  }
  const url = sanitizedProbe.sanitizedUrl;
  const urlObj = new URL(url);
  const hasCredentials = hasCreds(urlObj);
  if (urlObj.username || urlObj.password) {
    requirements.push({ level: 'info', text: 'The address contains a login. It is kept only on this device, and it is hidden when shown in messages.' });
  }

  const base = { ...out, input, url, valid: true, rewrite, hasCredentials, requiresAuth: sanitizedProbe.requiresAuth || hasCredentials };

  const mixed = isMixedContent(url, ctx.pageProtocol);
  const addMixed = () => {
    if (mixed) {
      requirements.push({
        level: 'blocker',
        text: 'This address is http:// and TVmate is served over https://, so the browser will block it. Use the https version if one exists, or an https gateway.',
      });
    }
  };

  // 4. Video sites with an official embed.
  const embed = matchEmbed(urlObj, pageHost);
  if (embed) {
    if ('problem' in embed && embed.problem && !('embedUrl' in embed)) {
      return { ...base, family: 'embed', action: 'choose', format: 'embed', title: embed.label, summary: embed.problem, requirements, recordable: 'no', recordableReason: 'Nothing to record.', confidence: 'medium' };
    }
    if ('embedUrl' in embed) {
      return {
        ...base,
        family: 'embed',
        action: 'embed',
        format: 'embed',
        title: embed.label,
        summary: 'Plays in the site\u2019s own embedded player, with its controls.',
        engine: `Embedded ${embed.provider === 'youtube' ? 'YouTube' : embed.provider === 'twitch' ? 'Twitch' : 'Vimeo'} player`,
        confidence: 'high',
        embed: { provider: embed.provider, embedUrl: embed.embedUrl, isLive: embed.isLive },
        isLive: Boolean(embed.isLive),
        requirements: [...requirements, { level: 'info', text: 'Embeds cannot be recorded, queued or shown in the camera grid.' }],
        recordable: 'no',
        recordableReason: 'Embedded players belong to the other site, so TVmate cannot capture them.',
      };
    }
  }

  // 5. Cloud camera apps: a web page, not a stream.
  const cloud = matchCloudBrand(urlObj.hostname);
  if (cloud && !/\.(m3u8|mpd|mp4|mjpe?g)(\?|$)/i.test(urlObj.pathname)) {
    return {
      ...base,
      family: 'camera',
      action: 'needs_gateway',
      format: 'unknown',
      title: `${cloud.brand} link`,
      summary: 'This is a page in the app\u2019s cloud, not a video stream.',
      engine: 'None',
      confidence: 'high',
      requirements: [...requirements, { level: 'blocker', text: cloud.advice }],
      camera: { presetId: cloud.id, brand: cloud.brand, transport: 'cloud', steps: [] },
      recordable: 'no',
      recordableReason: 'There is no stream to record until a bridge provides one.',
    };
  }

  // 6. Cameras and camera apps that expose a stream.
  const preset = matchCameraPreset(urlObj);
  if (preset) {
    const format: MediaFormat = preset.format;
    const needsGateway = needsGatewayFor(format);
    // Camera tiles are web only, so a natively played feed opens once instead of joining the grid.
    const nativeOnly = GATEWAY_FORMATS.has(format) && !needsGateway;
    addMixed();
    if (needsGateway) {
      requirements.push({
        level: 'blocker',
        text: 'Browsers cannot play RTSP. Put a gateway such as go2rtc or MediaMTX in front of the camera and use the HLS or WebRTC address it gives you.',
      });
    }
    const rec = recordability('camera', format);
    return {
      ...base,
      family: 'camera',
      action: needsGateway ? 'needs_gateway' : nativeOnly ? 'play' : 'add_camera',
      format,
      title: preset.brand,
      summary: needsGateway
        ? 'A camera address that needs a gateway before a browser can show it.'
        : nativeOnly
        ? 'A camera feed for the built-in player.'
        : `A live camera feed (${getFormatLabel(format)}). Save it as a camera to keep it in your grid.`,
      engine: needsGateway ? 'Gateway required' : nativeOnly ? 'Built-in player' : ENGINE_BY_FORMAT[format] ?? '',
      confidence: 'high',
      requirements,
      camera: { presetId: preset.id, brand: preset.brand, transport: preset.transport, steps: preset.steps },
      recordable: rec.recordable,
      recordableReason: rec.reason,
      isLive: true,
    };
  }

  // 7. Everything else: use the media classifier.
  const c = sanitizedProbe;
  const format = c.expectedFormat;
  addMixed();

  if (format === 'm3u_playlist' || format === 'pls_playlist' || format === 'xspf_playlist' || format === 'asx_playlist') {
    return {
      ...base,
      family: 'playlist',
      action: 'import_playlist',
      format,
      title: getFormatLabel(format),
      summary: 'A list of channels or stations. Importing adds it as a source and keeps it in sync.',
      engine: 'Playlist import',
      confidence: c.confidence,
      requirements: [...requirements, { level: 'info', text: 'Playlists are fetched by the browser, so the server must allow cross-origin reads (CORS). Use Check connection if the import fails.' }],
      ...recordabilityPick('playlist', format),
    };
  }
  if (format === 'xmltv') {
    return {
      ...base,
      family: 'guide',
      action: 'import_guide',
      format,
      title: 'XMLTV programme guide',
      summary: 'Programme data for your channels. Importing adds it as a guide source.',
      engine: 'Guide import',
      confidence: c.confidence,
      requirements,
      ...recordabilityPick('guide', format),
    };
  }
  if (c.likelySourceType === 'xtream' || c.likelySourceType === 'stalker') {
    return {
      ...base,
      family: 'provider',
      action: 'add_provider',
      format: 'unknown',
      title: c.likelySourceType === 'xtream' ? 'Xtream provider' : 'Stalker portal',
      summary:
        c.likelySourceType === 'xtream'
          ? 'A provider account. Add it as a source to load channels, movies and series.'
          : 'A Stalker portal. It needs a MAC address, and usually a gateway (see the guide).',
      engine: 'Source manager',
      confidence: c.confidence,
      requirements,
      ...recordabilityPick('provider', 'unknown'),
    };
  }

  // A server name with nothing after it is how providers hand out their address. It is not a stream.
  if (format === 'unknown' && isBareServer(urlObj)) {
    return {
      ...base,
      family: 'provider',
      action: 'add_provider',
      format: 'unknown',
      title: 'Provider server address',
      summary: 'Sign in under Sources: Xtream if you were given a username and password, Stalker if you were given a MAC address.',
      engine: 'Source manager',
      confidence: 'medium',
      requirements,
      ...recordabilityPick('provider', 'unknown'),
    };
  }

  const needsGateway = needsGatewayFor(format);
  const nativeOnly = GATEWAY_FORMATS.has(format) && !needsGateway;
  if (needsGateway) {
    requirements.push({
      level: 'blocker',
      text: `${format.toUpperCase()} cannot be decoded by a browser. Use a gateway (go2rtc, MediaMTX, ffmpeg) to republish it as HLS or WebRTC, then paste that address.`,
    });
  }
  for (const note of nativeOnly ? [] : c.compatibilityNotes) requirements.push({ level: 'info', text: note });

  const family = AUDIO_FORMATS.has(format) ? 'audio' : format === 'mjpeg' || format === 'snapshot' || format === 'webrtc' ? 'camera' : format === 'unknown' ? 'unknown' : 'stream';
  const rec = recordability(family, format);
  const action = needsGateway ? 'needs_gateway' : family === 'camera' ? 'add_camera' : family === 'unknown' ? 'choose' : 'play';

  return {
    ...base,
    family,
    action,
    format,
    title: format === 'unknown' ? 'Unrecognised link' : getFormatLabel(format).replace(nativeOnly ? ' (Gateway)' : '', ''),
    summary:
      format === 'unknown'
        ? 'TVmate could not tell what this is. Choose the format below, or try playing it and see.'
        : needsGateway
          ? 'Needs a gateway before it can play here.'
          : family === 'camera'
            ? 'A live camera feed. Open it once, or save it as a camera.'
            : family === 'audio'
              ? 'Plays as audio.'
              : LIVE_FORMATS.has(format)
                ? 'A live stream. Opens in the player.'
                : 'Opens in the player.',
    engine: needsGateway ? 'Gateway required' : nativeOnly ? 'Built-in player' : ENGINE_BY_FORMAT[format] ?? '',
    confidence: c.confidence,
    requirements,
    recordable: rec.recordable,
    recordableReason: rec.reason,
    isLive: LIVE_FORMATS.has(format) || format === 'hls',
  };
}

/** A domain name (not a bare IP, which is usually a camera) with no path, query or login. */
function isBareServer(u: URL): boolean {
  return /^https?:$/.test(u.protocol) && u.pathname === '/' && !u.search && !u.username && /\.[a-z]{2,}$/i.test(u.hostname);
}

function recordabilityPick(family: LinkDetection['family'], format: MediaFormat) {
  const r = recordability(family, format);
  return { recordable: r.recordable, recordableReason: r.reason };
}

/** What a format means for the action, used when the person overrides the detected format. */
export function actionForFormat(format: MediaFormat): LinkDetection['action'] {
  if (format === 'm3u_playlist' || format === 'pls_playlist' || format === 'xspf_playlist' || format === 'asx_playlist') return 'import_playlist';
  if (format === 'xmltv') return 'import_guide';
  if (GATEWAY_FORMATS.has(format)) return needsGatewayFor(format) ? 'needs_gateway' : 'play';
  if (format === 'mjpeg' || format === 'snapshot' || format === 'webrtc') return 'add_camera';
  if (format === 'embed') return 'embed';
  if (format === 'unknown') return 'choose';
  return 'play';
}

export function isLiveFormat(format: MediaFormat): boolean {
  return LIVE_FORMATS.has(format) || format === 'hls';
}
