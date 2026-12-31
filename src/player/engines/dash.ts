import type * as DashJs from 'dashjs';
import type { DrmConfig } from '../../types/media';
import { explainDrmFailure, hexToBase64Url, KEY_SYSTEM_IDS } from '../drm';
import type { QualityOption, TrackOption } from '../PlaybackEngine';
import type { EngineHost } from './host';

function buildDashProtectionData(drm: DrmConfig): Record<string, Record<string, unknown>> {
  const keySystem = KEY_SYSTEM_IDS[drm.system];
  const data: Record<string, unknown> = { priority: 0 };

  if (drm.licenseServerUrl) data.serverURL = drm.licenseServerUrl;
  if (drm.licenseHeaders) data.httpRequestHeaders = drm.licenseHeaders;
  if (drm.certificateUrl) data.certUrls = [drm.certificateUrl];

  if (drm.system === 'clearkey' && drm.clearKeys) {
    const keys: Record<string, string> = {};
    for (const [kid, key] of Object.entries(drm.clearKeys)) {
      keys[hexToBase64Url(kid)] = hexToBase64Url(key);
    }
    data.clearkeys = keys;
  }

  return { [keySystem]: data };
}


/** MPEG-DASH through dash.js, with Widevine, PlayReady and ClearKey protection data. */
export async function startDash(
  host: EngineHost,
  url: string,
  video: HTMLVideoElement,
  token: number,
  resumeAt?: number,
  drm?: DrmConfig
): Promise<void> {
  try {
    const dashjs = await import('dashjs');
    if (!host.isCurrent(token)) return;

    const player = dashjs.MediaPlayer().create();
    host.setDash(player);
    host.emit({
      stats: { engineName: 'dash.js', formatLabel: 'MPEG-DASH', drmSystem: host.drmLabel },
    });

    if (drm) {
      player.setProtectionData(
        buildDashProtectionData(drm) as unknown as Parameters<typeof player.setProtectionData>[0]
      );
    }

    player.initialize();
    player.attachView(video);
    // Styled (TTML) subtitles are drawn into an element of their own, over the picture.
    const captions = video.parentElement?.appendChild(document.createElement('div'));
    if (captions) {
      captions.dataset.dashCaptions = '';
      captions.style.cssText = 'position:absolute;inset:0;pointer-events:none';
      player.attachTTMLRenderingDiv(captions);
    }
    player.setAutoPlay(true);
    player.attachSource(url, resumeAt && resumeAt > 3 ? resumeAt : undefined);

    player.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => {
      const reps = player.getRepresentationsByType('video') || [];
      const qualities: QualityOption[] = [
        { id: 'auto', label: 'Auto' },
        ...reps.map((r, idx) => ({
          id: String(idx),
          label: r.height ? `${r.height}p` : `${Math.round(r.bitrateInKbit)} kbps`,
          height: r.height,
          bitrateKbps: Math.round(r.bitrateInKbit),
        })),
      ];

      const audioTracks = (player.getTracksFor('audio') || []).map((t, idx) => ({
        id: String(idx),
        label: t.lang || `Audio ${idx + 1}`,
        language: t.lang || undefined,
      }));

      const subtitleTracks: TrackOption[] = [
        ...(player.getTracksFor('text') || []).map((t, idx) => ({
          id: `dash_sub_${idx}`,
          label: t.lang || `Subtitle ${idx + 1}`,
          language: t.lang || undefined,
        })),
        ...host.externalSubtitleKeys().map((k) => ({ id: k, label: k, isExternal: true })),
      ];
      // Off until picked; the remembered choice selects itself from this list.
      player.enableText(false);
      host.emit({ qualities, audioTracks, subtitleTracks });
      if (!player.isDynamic() && host.snapshot.isLive) {
        host.emit({ isLive: false, seekable: true });
      }
    });

    if (drm) {
      player.on(dashjs.MediaPlayer.events.KEY_ERROR, (e) => {
        const err = (e as { error?: { message?: string; code?: number } }).error;
        host.fail(explainDrmFailure(err?.message || 'The license request failed.'), {
          retriable: false,
        });
      });
      player.on(dashjs.MediaPlayer.events.LICENSE_REQUEST_COMPLETE, (e) => {
        const err = (e as { error?: { message?: string } }).error;
        if (err) {
          host.fail(explainDrmFailure(err.message || 'The license request failed.'), {
            retriable: false,
          });
        }
      });
    }

    player.on(dashjs.MediaPlayer.events.ERROR, (e) => {
      const err = (e as { error?: { message?: string; code?: number } }).error;
      const msg = err?.message || 'MPEG-DASH playback error';
      host.fail(drm ? explainDrmFailure(msg) : msg);
    });
  } catch (err) {
    host.fail(err instanceof Error ? err.message : 'Failed to initialize MPEG-DASH engine.');
  }
}


