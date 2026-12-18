import { localDb } from '../db/indexedDb';
import { credentialVault } from '../security/cryptoVault';
import type { MediaSource } from '../types/media';
import { parseM3uPlaylist } from './m3uAdapter';
import { syncStalkerSource, testStalkerConnection } from './stalkerAdapter';
import { parseXmltv } from './xmltvAdapter';
import { syncXtreamSource, testXtreamConnection } from './xtreamAdapter';

export interface SourceSyncOutcome {
  source: MediaSource;
  warnings: string[];
}

async function resolveSourceSecret(source: MediaSource): Promise<string> {
  if (!source.secretRefId) return '';
  const cached = credentialVault.getSessionSecret(source.secretRefId);
  if (cached !== undefined) return cached;

  const encrypted = await localDb.getVaultSecret(source.secretRefId);
  if (!encrypted) return '';

  if (!credentialVault.isUnlocked()) {
    throw new Error(
      `Credentials for "${source.name}" are encrypted in the vault. Unlock the Vault in Settings first.`
    );
  }
  return credentialVault.decryptSecret(encrypted);
}

export async function testSourceConnection(
  source: MediaSource,
  overrideSecret?: string
): Promise<{ ok: boolean; message: string }> {
  if (source.isSamplePack) {
    return { ok: true, message: 'Built-in Public Open-Media Starter Pack ready.' };
  }

  if (source.type === 'xtream') {
    const password = overrideSecret ?? (await resolveSourceSecret(source));
    if (!source.url || !source.username || !password) {
      return { ok: false, message: 'Portal URL, username, and password are required.' };
    }
    return testXtreamConnection({
      portalUrl: source.url,
      username: source.username,
      password,
      preferHls: source.config?.preferHlsOutput ?? true,
    });
  }

  if (source.type === 'stalker') {
    if (!source.url || !source.macAddress) {
      return { ok: false, message: 'Portal URL and MAC address are required.' };
    }
    return testStalkerConnection({
      portalUrl: source.url,
      macAddress: source.macAddress,
    });
  }

  if (source.type === 'm3u' || source.type === 'xmltv') {
    if (!source.url) {
      return { ok: true, message: 'Local imported file source is active.' };
    }
    try {
      const res = await fetch(source.url, { method: 'GET' });
      if (!res.ok) {
        return { ok: false, message: `Server returned HTTP ${res.status}.` };
      }
      return { ok: true, message: `Endpoint reachable (HTTP ${res.status}).` };
    } catch {
      return {
        ok: false,
        message:
          'Unable to fetch URL directly from browser (possible CORS restriction or offline network).',
      };
    }
  }

  if (source.type === 'direct') {
    return { ok: Boolean(source.url), message: source.url ? 'Direct media link ready.' : 'Missing URL.' };
  }

  return { ok: true, message: 'Source configured.' };
}

export async function refreshSourceData(
  source: MediaSource,
  options?: { overrideSecret?: string; rawPlaylistText?: string; rawXmltvText?: string }
): Promise<SourceSyncOutcome> {
  const warnings: string[] = [];

  if (source.type === 'm3u') {
    let text = options?.rawPlaylistText || '';
    if (!text && source.url) {
      const res = await fetch(source.url);
      if (!res.ok) {
        throw new Error(`Playlist download failed (HTTP ${res.status}).`);
      }
      text = await res.text();
    }
    if (!text) {
      throw new Error('No playlist URL or imported M3U file content available to refresh.');
    }

    const parsed = parseM3uPlaylist(text, source.id);
    warnings.push(...parsed.warnings);

    await Promise.all([
      localDb.replaceSourceChannels(source.id, parsed.channels),
      localDb.replaceSourceVod(source.id, parsed.vod),
      localDb.replaceSourceSeries(source.id, []),
    ]);

    let epgCount = 0;
    const epgUrl = source.xmltvUrl || parsed.detectedEpgUrls[0];
    if (epgUrl) {
      try {
        const epgRes = await fetch(epgUrl);
        if (epgRes.ok) {
          const xml = await epgRes.text();
          const epgParsed = parseXmltv(xml, source.id);
          await localDb.replaceSourceEpg(source.id, epgParsed.programs);
          epgCount = epgParsed.programs.length;
        }
      } catch {
        warnings.push('Associated XMLTV EPG could not be fetched (CORS or network issue).');
      }
    }

    const updated: MediaSource = {
      ...source,
      lastSyncedAt: Date.now(),
      status: { state: 'connected', message: 'Playlist synced', checkedAt: Date.now() },
      itemCounts: {
        live: parsed.channels.length,
        vod: parsed.vod.length,
        series: 0,
        epg: epgCount,
      },
    };
    await localDb.saveSource(updated);
    return { source: updated, warnings };
  }

  if (source.type === 'xmltv') {
    let xml = options?.rawXmltvText || '';
    if (!xml && source.url) {
      const res = await fetch(source.url);
      if (!res.ok) throw new Error(`XMLTV download failed (HTTP ${res.status}).`);
      xml = await res.text();
    }
    if (!xml) throw new Error('No XMLTV URL or file content available.');

    const parsed = parseXmltv(xml, source.id);
    await localDb.replaceSourceEpg(source.id, parsed.programs);

    const updated: MediaSource = {
      ...source,
      lastSyncedAt: Date.now(),
      status: { state: 'connected', message: 'XMLTV guide synced', checkedAt: Date.now() },
      itemCounts: { live: 0, vod: 0, series: 0, epg: parsed.programs.length },
    };
    await localDb.saveSource(updated);
    return { source: updated, warnings };
  }

  if (source.type === 'xtream') {
    const password = options?.overrideSecret ?? (await resolveSourceSecret(source));
    if (!source.url || !source.username || !password) {
      throw new Error('Xtream source is missing portal URL, username, or password.');
    }

    const synced = await syncXtreamSource(source.id, {
      portalUrl: source.url,
      username: source.username,
      password,
      preferHls: source.config?.preferHlsOutput ?? true,
    });

    await Promise.all([
      localDb.replaceSourceChannels(source.id, synced.channels),
      localDb.replaceSourceVod(source.id, synced.vod),
      localDb.replaceSourceSeries(source.id, synced.series),
    ]);

    const updated: MediaSource = {
      ...source,
      lastSyncedAt: Date.now(),
      status: { state: 'connected', message: `Active (${synced.serverInfo.status})`, checkedAt: Date.now() },
      itemCounts: {
        live: synced.channels.length,
        vod: synced.vod.length,
        series: synced.series.length,
        epg: synced.epg.length,
      },
    };
    await localDb.saveSource(updated);
    return { source: updated, warnings };
  }

  if (source.type === 'stalker') {
    if (!source.url || !source.macAddress) {
      throw new Error('Stalker source requires portal URL and MAC address.');
    }
    const synced = await syncStalkerSource(source.id, {
      portalUrl: source.url,
      macAddress: source.macAddress,
    });
    await localDb.replaceSourceChannels(source.id, synced.channels);

    const updated: MediaSource = {
      ...source,
      lastSyncedAt: Date.now(),
      status: { state: 'connected', message: 'Stalker portal synced', checkedAt: Date.now() },
      itemCounts: { live: synced.channels.length, vod: 0, series: 0, epg: 0 },
    };
    await localDb.saveSource(updated);
    return { source: updated, warnings };
  }

  const updated: MediaSource = {
    ...source,
    lastSyncedAt: Date.now(),
    status: { state: 'connected', message: 'Ready', checkedAt: Date.now() },
  };
  await localDb.saveSource(updated);
  return { source: updated, warnings };
}
