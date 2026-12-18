import { sanitizeText, sanitizeUrl } from '../security/cryptoVault';
import type { Channel } from '../types/media';

export interface StalkerConfig {
  portalUrl: string;
  macAddress: string;
  token?: string;
}

export interface StalkerSyncResult {
  channels: Channel[];
  token?: string;
  profileName?: string;
}

const MAC_RE = /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/;

export function validateMacAddress(mac: string): boolean {
  return MAC_RE.test(mac.trim());
}

function normalizeStalkerEndpoint(raw: string): string {
  const checked = sanitizeUrl(raw);
  if (!checked.valid) {
    throw new Error(checked.error || 'Invalid Stalker portal URL.');
  }
  const u = new URL(checked.url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Stalker portal URL must use http:// or https://.');
  }
  const base = u.origin + u.pathname.replace(/\/+$/, '');
  if (base.endsWith('/portal.php') || base.endsWith('/server/load.php')) {
    return base;
  }
  return `${base}/portal.php`;
}

export async function testStalkerConnection(config: StalkerConfig): Promise<{
  ok: boolean;
  message: string;
  token?: string;
}> {
  if (!validateMacAddress(config.macAddress)) {
    return {
      ok: false,
      message: 'MAC address must follow AA:BB:CC:DD:EE:FF format.',
    };
  }

  const endpoint = normalizeStalkerEndpoint(config.portalUrl);
  const handshakeUrl = `${endpoint}?type=stb&action=handshake&token=&JsHttpRequest=1-xml`;

  try {
    const res = await fetch(handshakeUrl, {
      method: 'GET',
      headers: {
        'X-User-Agent': 'Model: MAG250; Link: WiFi',
      },
    });
    if (!res.ok) {
      return {
        ok: false,
        message: `Portal responded with HTTP ${res.status}.`,
      };
    }
    const payload = (await res.json()) as { js?: { token?: string } };
    const token = payload?.js?.token;
    if (!token) {
      return {
        ok: false,
        message:
          'Portal handshake completed without issuing a session token. Verify MAC registration with provider.',
      };
    }
    return {
      ok: true,
      message: 'Handshake verified with Stalker portal.',
      token: sanitizeText(token, 256),
    };
  } catch {
    return {
      ok: false,
      message:
        'Browser request blocked by portal CORS or network policy. Stalker/Ministra portals require CORS headers or a local authorized gateway.',
    };
  }
}

export async function syncStalkerSource(
  sourceId: string,
  config: StalkerConfig
): Promise<StalkerSyncResult> {
  const handshake = await testStalkerConnection(config);
  if (!handshake.ok || !handshake.token) {
    throw new Error(handshake.message);
  }

  const endpoint = normalizeStalkerEndpoint(config.portalUrl);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${handshake.token}`,
    'X-User-Agent': 'Model: MAG250; Link: WiFi',
  };

  const listUrl = `${endpoint}?type=itv&action=get_all_channels&JsHttpRequest=1-xml`;
  const res = await fetch(listUrl, { headers });
  if (!res.ok) {
    throw new Error(`Failed to fetch Stalker channel list (HTTP ${res.status}).`);
  }

  const json = (await res.json()) as {
    js?: {
      data?: Array<{
        id: string;
        number?: string | number;
        name: string;
        cmd: string;
        logo?: string;
        tv_genre_id?: string;
        xmltv_id?: string;
      }>;
    };
  };

  const rows = json?.js?.data || [];
  const channels: Channel[] = rows
    .map((row, idx): Channel | null => {
      const rawCmd = (row.cmd || '').replace(/^ffmpeg\s+/i, '').trim();
      const urlCheck = sanitizeUrl(rawCmd);
      if (!urlCheck.valid) return null;
      const logoCheck = row.logo ? sanitizeUrl(row.logo) : null;

      return {
        id: `${sourceId}_stk_${row.id || idx + 1}`,
        sourceId,
        number: Number(row.number) || idx + 1,
        name: sanitizeText(row.name, 160) || `Channel ${idx + 1}`,
        streamUrl: urlCheck.url,
        formatHint: urlCheck.url.includes('.m3u8') ? 'hls' : 'unknown',
        logo: logoCheck?.valid ? logoCheck.url : undefined,
        group: row.tv_genre_id ? `Genre ${sanitizeText(row.tv_genre_id, 40)}` : 'Stalker TV',
        epgId: sanitizeText(row.xmltv_id || '', 120) || undefined,
      };
    })
    .filter((c): c is Channel => c !== null);

  return {
    channels,
    token: handshake.token,
  };
}
