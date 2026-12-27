import { hasNativeFetch } from '../platform/host';
import { sanitizeUrl } from '../security/cryptoVault';
import type { MediaFormat, SourceType, UrlClassification } from '../types/media';

const EXT_TO_FORMAT: Record<string, MediaFormat> = {
  m3u8: 'hls',
  m3u: 'm3u_playlist',
  mpd: 'dash',
  mp4: 'mp4',
  m4v: 'mp4',
  mov: 'mp4',
  webm: 'webm',
  mp3: 'mp3',
  aac: 'aac',
  m4a: 'aac',
  wav: 'wav',
  ogg: 'webm',
  xml: 'xmltv',
  mjpg: 'mjpeg',
  mjpeg: 'mjpeg',
  ts: 'mpegts',
  m2ts: 'mpegts',
  flv: 'flv',
  mkv: 'mkv',
  opus: 'opus',
  oga: 'opus',
  flac: 'flac',
  jpg: 'snapshot',
  jpeg: 'snapshot',
  png: 'snapshot',
  pls: 'pls_playlist',
  xspf: 'xspf_playlist',
  asx: 'asx_playlist',
};

export function detectProtocolNeedsGateway(protocol: string): boolean {
  return ['rtsp:', 'rtsps:', 'rtp:', 'udp:', 'rtmp:', 'rtmps:', 'srt:'].includes(protocol.toLowerCase());
}

export function classifyMediaUrl(rawInput: string): UrlClassification {
  const sanitized = sanitizeUrl(rawInput);

  if (!sanitized.valid) {
    return {
      rawUrl: rawInput,
      sanitizedUrl: '',
      isValid: false,
      validationError: sanitized.error,
      likelySourceType: 'direct',
      expectedFormat: 'unknown',
      requiresAuth: false,
      browserCompatible: false,
      requiresGateway: false,
      confidence: 'low',
      explanation: sanitized.error || 'Invalid URL.',
      compatibilityNotes: [],
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(sanitized.url);
  } catch {
    return {
      rawUrl: rawInput,
      sanitizedUrl: '',
      isValid: false,
      validationError: 'Malformed URL.',
      likelySourceType: 'direct',
      expectedFormat: 'unknown',
      requiresAuth: false,
      browserCompatible: false,
      requiresGateway: false,
      confidence: 'low',
      explanation: 'Malformed URL.',
      compatibilityNotes: [],
    };
  }

  const proto = parsed.protocol.toLowerCase();
  const pathLower = parsed.pathname.toLowerCase();
  const fullLower = parsed.toString().toLowerCase();
  const extMatch = pathLower.match(/\.([a-z0-9]{2,6})$/);
  const ext = extMatch ? extMatch[1] : '';

  const hasUrlCreds = Boolean(parsed.username || parsed.password);
  const hasQueryCreds =
    parsed.searchParams.has('username') ||
    parsed.searchParams.has('password') ||
    parsed.searchParams.has('token') ||
    parsed.searchParams.has('auth');

  const notes: string[] = [];

  if (
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    !hasNativeFetch() &&
    proto === 'http:'
  ) {
    notes.push(
      'Mixed-content notice: HTTP streams on an HTTPS page may be blocked by browser security policies.'
    );
  }

  if (hasUrlCreds || hasQueryCreds) {
    notes.push(
      'Credentials detected in URL. TVmate OP redacts sensitive parameters from history and logs.'
    );
  }

  // Non-browser native streaming protocols (RTSP, RTP, UDP)
  if (detectProtocolNeedsGateway(proto)) {
    const format: MediaFormat =
      proto === 'rtsp:' || proto === 'rtsps:'
        ? 'rtsp'
        : proto === 'rtp:'
        ? 'rtp'
        : proto === 'rtmp:' || proto === 'rtmps:'
        ? 'rtmp'
        : proto === 'srt:'
        ? 'srt'
        : 'udp';

    return {
      rawUrl: rawInput,
      sanitizedUrl: sanitized.url,
      isValid: true,
      likelySourceType: format === 'rtsp' ? 'camera' : 'direct',
      expectedFormat: format,
      requiresAuth: hasUrlCreds,
      browserCompatible: false,
      requiresGateway: true,
      confidence: 'high',
      explanation: `${proto.replace(':', '').toUpperCase()} is not natively playable by web browsers. Connect via an authorized WebRTC (WHEP) or HLS gateway.`,
      compatibilityNotes: [
        ...notes,
        'Configure a MediaMTX, go2rtc, or compatible HLS/WebRTC gateway endpoint to bridge this feed into the browser.',
      ],
    };
  }

  // WebRTC / WHEP signaling endpoints
  if (
    proto === 'webrtc:' ||
    pathLower.includes('/whep') ||
    pathLower.endsWith('/webrtc') ||
    fullLower.includes('webrtc://')
  ) {
    return {
      rawUrl: rawInput,
      sanitizedUrl: sanitized.url,
      isValid: true,
      likelySourceType: 'camera',
      expectedFormat: 'webrtc',
      requiresAuth: hasUrlCreds || hasQueryCreds,
      browserCompatible: typeof RTCPeerConnection !== 'undefined',
      requiresGateway: false,
      confidence: 'high',
      explanation: 'Detected WebRTC / WHEP low-latency media endpoint.',
      compatibilityNotes: notes,
    };
  }

  // Xtream Codes portal detection
  if (
    pathLower.includes('player_api.php') ||
    (pathLower.includes('get.php') &&
      parsed.searchParams.has('username') &&
      parsed.searchParams.has('password'))
  ) {
    const isPlaylistExport = pathLower.includes('get.php');
    return {
      rawUrl: rawInput,
      sanitizedUrl: sanitized.url,
      isValid: true,
      likelySourceType: isPlaylistExport ? 'm3u' : 'xtream',
      expectedFormat: isPlaylistExport ? 'm3u_playlist' : 'unknown',
      requiresAuth: true,
      browserCompatible: true,
      requiresGateway: false,
      confidence: 'high',
      explanation: isPlaylistExport
        ? 'Detected Xtream M3U playlist export URL (get.php).'
        : 'Detected Xtream Codes API endpoint (player_api.php).',
      compatibilityNotes: notes,
    };
  }

  // Stalker / Ministra portal detection
  if (
    pathLower.includes('portal.php') ||
    pathLower.includes('/stalker_portal') ||
    pathLower.includes('/ministra')
  ) {
    return {
      rawUrl: rawInput,
      sanitizedUrl: sanitized.url,
      isValid: true,
      likelySourceType: 'stalker',
      expectedFormat: 'unknown',
      requiresAuth: true,
      browserCompatible: true,
      requiresGateway: false,
      confidence: 'high',
      explanation: 'Detected Stalker / Ministra portal endpoint.',
      compatibilityNotes: [
        ...notes,
        'Stalker portals typically require a registered MAC address and CORS-accessible portal API.',
      ],
    };
  }

  // XMLTV EPG detection
  if (
    ext === 'xml' ||
    pathLower.includes('xmltv') ||
    parsed.searchParams.get('type') === 'xmltv'
  ) {
    return {
      rawUrl: rawInput,
      sanitizedUrl: sanitized.url,
      isValid: true,
      likelySourceType: 'xmltv',
      expectedFormat: 'xmltv',
      requiresAuth: hasUrlCreds || hasQueryCreds,
      browserCompatible: true,
      requiresGateway: false,
      confidence: 'high',
      explanation: 'Detected XMLTV Electronic Program Guide (EPG) source.',
      compatibilityNotes: notes,
    };
  }

  // Distinguish HLS .m3u8 media manifest vs IPTV .m3u playlist
  if (ext === 'm3u8' || fullLower.includes('.m3u8')) {
    return {
      rawUrl: rawInput,
      sanitizedUrl: sanitized.url,
      isValid: true,
      likelySourceType: 'direct',
      expectedFormat: 'hls',
      requiresAuth: hasUrlCreds || hasQueryCreds,
      browserCompatible: true,
      requiresGateway: false,
      confidence: 'high',
      explanation: 'Detected HLS (.m3u8) adaptive media stream manifest (playable directly via HLS.js or native Safari HLS).',
      compatibilityNotes: notes,
    };
  }

  if (
    ext === 'm3u' ||
    parsed.searchParams.get('type')?.toLowerCase().startsWith('m3u') ||
    pathLower.endsWith('/playlist.m3u')
  ) {
    return {
      rawUrl: rawInput,
      sanitizedUrl: sanitized.url,
      isValid: true,
      likelySourceType: 'm3u',
      expectedFormat: 'm3u_playlist',
      requiresAuth: hasUrlCreds || hasQueryCreds,
      browserCompatible: true,
      requiresGateway: false,
      confidence: 'high',
      explanation: 'Detected IPTV M3U channel playlist (importable into Source Manager).',
      compatibilityNotes: notes,
    };
  }

  // MJPEG camera feeds
  if (
    ext === 'mjpg' ||
    ext === 'mjpeg' ||
    pathLower.includes('mjpg') ||
    pathLower.includes('mjpeg') ||
    pathLower.includes('video.cgi') ||
    pathLower.includes('nphmotionjpeg')
  ) {
    return {
      rawUrl: rawInput,
      sanitizedUrl: sanitized.url,
      isValid: true,
      likelySourceType: 'camera',
      expectedFormat: 'mjpeg',
      requiresAuth: hasUrlCreds || hasQueryCreds,
      browserCompatible: true,
      requiresGateway: false,
      confidence: 'high',
      explanation: 'Detected MJPEG live camera stream.',
      compatibilityNotes: notes,
    };
  }

  // Known container/audio/DASH extensions
  if (ext && EXT_TO_FORMAT[ext]) {
    const fmt = EXT_TO_FORMAT[ext];
    const isAudio = fmt === 'mp3' || fmt === 'aac' || fmt === 'wav' || fmt === 'opus' || fmt === 'flac';
    const isDash = fmt === 'dash';
    return {
      rawUrl: rawInput,
      sanitizedUrl: sanitized.url,
      isValid: true,
      likelySourceType: 'direct',
      expectedFormat: fmt,
      requiresAuth: hasUrlCreds || hasQueryCreds,
      browserCompatible: true,
      requiresGateway: false,
      confidence: 'high',
      explanation: isDash
        ? 'Detected MPEG-DASH (.mpd) adaptive stream.'
        : isAudio
        ? `Detected direct ${fmt.toUpperCase()} audio stream.`
        : `Detected direct ${fmt.toUpperCase()} media stream.`,
      compatibilityNotes: notes,
    };
  }

  // Unknown format — never blindly assume M3U!
  return {
    rawUrl: rawInput,
    sanitizedUrl: sanitized.url,
    isValid: true,
    likelySourceType: 'direct',
    expectedFormat: 'unknown',
    requiresAuth: hasUrlCreds || hasQueryCreds,
    browserCompatible: true,
    requiresGateway: false,
    confidence: 'low',
    explanation:
      'URL format could not be automatically determined from its path or extension. Select the source or stream type manually below.',
    compatibilityNotes: [
      ...notes,
      'Choose whether this is an HLS stream, MPEG-DASH manifest, direct video/audio file, M3U playlist, or camera feed.',
    ],
  };
}

export function getFormatLabel(format: MediaFormat): string {
  const labels: Record<MediaFormat, string> = {
    hls: 'HLS (.m3u8)',
    dash: 'MPEG-DASH (.mpd)',
    mp4: 'MP4 Video',
    webm: 'WebM Media',
    mp3: 'MP3 Audio',
    aac: 'AAC Audio',
    wav: 'WAV Audio',
    webrtc: 'WebRTC',
    mjpeg: 'MJPEG Camera',
    rtsp: 'RTSP (Gateway)',
    rtp: 'RTP (Gateway)',
    udp: 'UDP (Gateway)',
    rtmp: 'RTMP (Gateway)',
    srt: 'SRT (Gateway)',
    mpegts: 'MPEG-TS (.ts)',
    flv: 'FLV video',
    mkv: 'Matroska (.mkv)',
    opus: 'Opus / Ogg audio',
    flac: 'FLAC audio',
    snapshot: 'Snapshot camera',
    embed: 'Embedded player',
    m3u_playlist: 'M3U Playlist',
    pls_playlist: 'PLS Playlist',
    xspf_playlist: 'XSPF Playlist',
    asx_playlist: 'ASX Playlist',
    xmltv: 'XMLTV EPG',
    unknown: 'Auto / Unclassified',
  };
  return labels[format] || 'Media';
}
