import { sanitizeUrl } from '../security/cryptoVault';
import type { DrmConfig, DrmSystem } from '../types/media';

/**
 * Encrypted Media Extensions (EME) helpers.
 *
 * TVmate OP only plays protected content that the user is entitled to:
 * license servers, certificates, headers and keys are supplied by the user or
 * their provider and are passed straight to the browser's CDM. Nothing here
 * extracts, stores or circumvents content protection.
 */

export const KEY_SYSTEM_IDS: Record<DrmSystem, string> = {
  widevine: 'com.widevine.alpha',
  playready: 'com.microsoft.playready',
  fairplay: 'com.apple.fps',
  clearkey: 'org.w3.clearkey',
};

export const DRM_LABELS: Record<DrmSystem, string> = {
  widevine: 'Widevine',
  playready: 'PlayReady',
  fairplay: 'FairPlay',
  clearkey: 'ClearKey',
};

export const DRM_SYSTEMS: DrmSystem[] = ['widevine', 'playready', 'fairplay', 'clearkey'];

export interface DrmSupport {
  supported: boolean;
  reason?: string;
}

export type DrmSupportMap = Record<DrmSystem, DrmSupport>;

const CAPABILITY_PROBES: Record<DrmSystem, MediaKeySystemConfiguration> = {
  widevine: {
    initDataTypes: ['cenc'],
    videoCapabilities: [
      { contentType: 'video/mp4;codecs="avc1.42E01E"', robustness: 'SW_SECURE_CRYPTO' },
    ],
    audioCapabilities: [{ contentType: 'audio/mp4;codecs="mp4a.40.2"', robustness: 'SW_SECURE_CRYPTO' }],
  },
  playready: {
    initDataTypes: ['cenc'],
    videoCapabilities: [{ contentType: 'video/mp4;codecs="avc1.42E01E"' }],
    audioCapabilities: [{ contentType: 'audio/mp4;codecs="mp4a.40.2"' }],
  },
  fairplay: {
    initDataTypes: ['sinf', 'skd', 'cenc'],
    videoCapabilities: [{ contentType: 'video/mp4;codecs="avc1.42E01E"' }],
  },
  clearkey: {
    initDataTypes: ['cenc', 'keyids', 'webm'],
    videoCapabilities: [{ contentType: 'video/mp4;codecs="avc1.42E01E"' }],
  },
};

let cachedSupport: Promise<DrmSupportMap> | null = null;

/** Asks the browser which key systems it can actually open. Result is cached for the session. */
export function probeDrmSupport(): Promise<DrmSupportMap> {
  if (cachedSupport) return cachedSupport;

  cachedSupport = (async () => {
    const result = {} as DrmSupportMap;

    if (typeof navigator === 'undefined' || typeof navigator.requestMediaKeySystemAccess !== 'function') {
      for (const sys of DRM_SYSTEMS) {
        result[sys] = { supported: false, reason: 'This browser does not support Encrypted Media Extensions.' };
      }
      return result;
    }

    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      for (const sys of DRM_SYSTEMS) {
        result[sys] = { supported: false, reason: 'DRM playback requires HTTPS (a secure context).' };
      }
      return result;
    }

    await Promise.all(
      DRM_SYSTEMS.map(async (sys) => {
        try {
          await navigator.requestMediaKeySystemAccess(KEY_SYSTEM_IDS[sys], [CAPABILITY_PROBES[sys]]);
          result[sys] = { supported: true };
        } catch {
          result[sys] = {
            supported: false,
            reason: `${DRM_LABELS[sys]} is not available in this browser or on this device.`,
          };
        }
      })
    );
    return result;
  })();

  return cachedSupport;
}

/** Test hook: forget the cached probe result. */
export function resetDrmProbeCache(): void {
  cachedSupport = null;
}

export interface DrmSelection {
  config?: DrmConfig;
  error?: string;
}

/** Picks the first configured key system that this browser supports. */
export async function selectDrmConfig(configs: DrmConfig[]): Promise<DrmSelection> {
  const support = await probeDrmSupport();
  for (const cfg of configs) {
    if (support[cfg.system]?.supported) return { config: cfg };
  }

  const wanted = configs.map((c) => DRM_LABELS[c.system]).join(' / ');
  const firstReason = configs.map((c) => support[c.system]?.reason).find(Boolean);
  return {
    error: `This stream is protected with ${wanted}, which this browser cannot use. ${firstReason ?? ''}`.trim(),
  };
}

const HEX_KEY_RE = /^[0-9a-f]{32}$/i;
const HEADER_NAME_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
// Headers the browser forbids scripts from setting, so silently dropping them would hide a broken config.
const FORBIDDEN_HEADERS = new Set([
  'host',
  'origin',
  'referer',
  'user-agent',
  'cookie',
  'content-length',
  'connection',
  'accept-encoding',
]);

export interface DrmValidation {
  valid: boolean;
  config?: DrmConfig;
  errors: string[];
}

function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function validateHttpsUrl(raw: string, label: string, errors: string[]): string | undefined {
  const checked = sanitizeUrl(raw);
  if (!checked.valid) {
    errors.push(`${label}: ${checked.error ?? 'invalid URL.'}`);
    return undefined;
  }
  const parsed = new URL(checked.url);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalHost(parsed.hostname))) {
    errors.push(`${label} must use https:// so license traffic is encrypted.`);
    return undefined;
  }
  return checked.url;
}

/** Validates and normalises user-entered DRM settings. */
export function validateDrmConfig(input: DrmConfig): DrmValidation {
  const errors: string[] = [];
  const system = input.system;

  if (!DRM_SYSTEMS.includes(system)) {
    return { valid: false, errors: [`Unknown DRM system "${String(system)}".`] };
  }

  const out: DrmConfig = { system };

  if (system === 'clearkey') {
    const keys: Record<string, string> = {};
    for (const [kid, key] of Object.entries(input.clearKeys ?? {})) {
      const k = kid.trim().replace(/-/g, '').toLowerCase();
      const v = key.trim().toLowerCase();
      if (!HEX_KEY_RE.test(k) || !HEX_KEY_RE.test(v)) {
        errors.push('ClearKey key IDs and keys must each be 32 hexadecimal characters.');
        break;
      }
      keys[k] = v;
    }
    if (errors.length === 0 && Object.keys(keys).length === 0) {
      if (input.licenseServerUrl) {
        const url = validateHttpsUrl(input.licenseServerUrl, 'ClearKey license server', errors);
        if (url) out.licenseServerUrl = url;
      } else {
        errors.push('ClearKey needs at least one key ID and key, or a license server URL.');
      }
    }
    if (Object.keys(keys).length > 0) out.clearKeys = keys;
  } else {
    if (!input.licenseServerUrl?.trim()) {
      errors.push(`${DRM_LABELS[system]} needs a license server URL.`);
    } else {
      const url = validateHttpsUrl(input.licenseServerUrl, `${DRM_LABELS[system]} license server`, errors);
      if (url) out.licenseServerUrl = url;
    }
  }

  if (system === 'fairplay') {
    if (!input.certificateUrl?.trim()) {
      errors.push('FairPlay needs an application certificate URL.');
    } else {
      const url = validateHttpsUrl(input.certificateUrl, 'FairPlay certificate URL', errors);
      if (url) out.certificateUrl = url;
    }
  }

  if (input.licenseHeaders) {
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(input.licenseHeaders)) {
      const n = name.trim();
      if (!n) continue;
      if (!HEADER_NAME_RE.test(n) || /[\r\n\u0000]/.test(value)) {
        errors.push(`Invalid license header "${n}".`);
        continue;
      }
      if (FORBIDDEN_HEADERS.has(n.toLowerCase()) || /^(sec-|proxy-)/i.test(n)) {
        errors.push(`Browsers do not allow scripts to set the "${n}" header on license requests.`);
        continue;
      }
      headers[n] = value;
    }
    if (Object.keys(headers).length > 0) out.licenseHeaders = headers;
  }

  return { valid: errors.length === 0, config: errors.length === 0 ? out : undefined, errors };
}

/** Hex string to unpadded base64url, the encoding dash.js expects for ClearKey. */
export function hexToBase64Url(hex: string): string {
  const bytes = hex.match(/.{2}/g)?.map((h) => parseInt(h, 16)) ?? [];
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Parses "Name=value&Name2=value2" (the Kodi inputstream.adaptive header syntax). */
export function parseHeaderString(raw: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const pair of raw.split('&')) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const name = pair.slice(0, idx).trim();
    let value = pair.slice(idx + 1);
    try {
      value = decodeURIComponent(value);
    } catch {
      // keep the raw value when it is not valid percent-encoding
    }
    headers[name] = value;
  }
  return headers;
}

export interface KodiLicenseParse {
  config?: DrmConfig;
  warning?: string;
}

/**
 * Maps the `#KODIPROP:inputstream.adaptive.license_type` / `license_key` pair that many
 * IPTV playlists use onto a DrmConfig. Only plain-binary license requests are supported;
 * templated request bodies and response transforms are reported as warnings, not guessed.
 */
export function parseKodiLicense(licenseType: string | undefined, licenseKey: string | undefined): KodiLicenseParse {
  if (!licenseType) return {};
  const type = licenseType.trim().toLowerCase();

  let system: DrmSystem | null = null;
  if (type.includes('widevine')) system = 'widevine';
  else if (type.includes('playready')) system = 'playready';
  else if (type.includes('fps') || type.includes('fairplay')) system = 'fairplay';
  else if (type.includes('clearkey')) system = 'clearkey';

  if (!system) return { warning: `Unrecognised DRM license type "${licenseType.trim()}".` };
  if (!licenseKey?.trim()) return { warning: `${DRM_LABELS[system]} entry has no license key or server.` };

  const key = licenseKey.trim();

  if (system === 'clearkey') {
    // "kid:key" (hex), or a JSON {"keys":[{"kty":"oct","k":"...","kid":"..."}]} document.
    const pair = key.match(/^([0-9a-f]{32}):([0-9a-f]{32})$/i);
    if (pair) {
      const v = validateDrmConfig({ system, clearKeys: { [pair[1]]: pair[2] } });
      return v.valid ? { config: v.config } : { warning: v.errors[0] };
    }
    if (/^https?:\/\//i.test(key)) {
      const v = validateDrmConfig({ system, licenseServerUrl: key.split('|')[0] });
      return v.valid ? { config: v.config } : { warning: v.errors[0] };
    }
    return { warning: 'ClearKey entry uses an unsupported key format (expected kid:key in hex).' };
  }

  const [url, headerPart, bodyPart, responsePart] = key.split('|');
  const nonTrivialBody = bodyPart && bodyPart.trim() !== '' && bodyPart.trim() !== 'R{SSM}';
  const nonTrivialResponse = responsePart && responsePart.trim() !== '' && responsePart.trim() !== 'R';
  if (nonTrivialBody || nonTrivialResponse) {
    return {
      warning: `${DRM_LABELS[system]} entry needs a custom license request/response format, which is not supported.`,
    };
  }

  const v = validateDrmConfig({
    system,
    licenseServerUrl: url,
    licenseHeaders: headerPart ? parseHeaderString(headerPart) : undefined,
  });
  return v.valid ? { config: v.config } : { warning: v.errors[0] };
}

/** Turns low-level EME / license failures into something the user can act on. */
export function explainDrmFailure(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('403') || m.includes('401') || m.includes('forbidden') || m.includes('unauthor')) {
    return 'The license server refused the request. Your subscription, token or license headers may be missing or expired.';
  }
  if (m.includes('cors') || m.includes('failed to fetch') || m.includes('networkerror')) {
    return 'The license server could not be reached from the browser (offline, blocked, or missing CORS headers).';
  }
  if (m.includes('keysystem') || m.includes('key system') || m.includes('mediakeys')) {
    return 'The browser could not open a content decryption module for this stream.';
  }
  if (m.includes('certificate')) {
    return 'The DRM certificate could not be loaded. Check the certificate URL.';
  }
  return message;
}
