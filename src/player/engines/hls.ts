import type Hls from 'hls.js';
import type { HlsConfig } from 'hls.js';
import type { DrmConfig } from '../../types/media';
import { explainDrmFailure, KEY_SYSTEM_IDS } from '../drm';
import type { QualityOption, TrackOption } from '../PlaybackEngine';
import type { EngineHost } from './host';

/** HLS through hls.js where Media Source Extensions exist, and the browser's own HLS where they do not. */
export async function startHls(
  host: EngineHost,
  url: string,
  video: HTMLVideoElement,
  token: number,
  resumeAt?: number,
  drm?: DrmConfig
): Promise<void> {
  let HlsCtor: typeof Hls;
  try {
    HlsCtor = (await import('hls.js')).default;
  } catch {
    if (host.isCurrent(token)) {
      host.fail('The HLS player could not be loaded. Check your connection and try again.');
    }
    return;
  }
  if (!host.isCurrent(token)) return;

  if (HlsCtor.isSupported()) {
    const config: Partial<HlsConfig> = {
      enableWorker: true,
      lowLatencyMode: host.preferLowLatency,
      backBufferLength: 60,
      startPosition: resumeAt && resumeAt > 3 ? resumeAt : -1,
    };

    if (drm) {
      const keySystem = KEY_SYSTEM_IDS[drm.system];
      const headers = drm.licenseHeaders ?? {};
      config.emeEnabled = true;
      config.drmSystems = {
        [keySystem]: {
          licenseUrl: drm.licenseServerUrl ?? '',
          ...(drm.certificateUrl ? { serverCertificateUrl: drm.certificateUrl } : {}),
        },
      } as unknown as HlsConfig['drmSystems'];
      config.licenseXhrSetup = (xhr, licenseUrl) => {
        if (xhr.readyState === 0) xhr.open('POST', licenseUrl, true);
        for (const [name, value] of Object.entries(headers)) {
          xhr.setRequestHeader(name, value);
        }
      };
    }

    const hls = new HlsCtor(config);
    host.setHls(hls);
    host.emit({
      stats: { engineName: 'HLS.js', formatLabel: 'HLS', drmSystem: host.drmLabel },
    });

    hls.loadSource(url);
    hls.attachMedia(video);

    hls.on(HlsCtor.Events.MANIFEST_PARSED, (_evt, data) => {
      const qualities: QualityOption[] = [
        { id: 'auto', label: 'Auto' },
        ...data.levels.map((lvl, idx) => ({
          id: String(idx),
          label: lvl.height ? `${lvl.height}p` : `${Math.round(lvl.bitrate / 1000)} kbps`,
          height: lvl.height,
          bitrateKbps: Math.round(lvl.bitrate / 1000),
        })),
      ];

      const audioTracks: TrackOption[] = hls.audioTracks.map((t, idx) => ({
        id: String(idx),
        label: t.name || t.lang || `Audio ${idx + 1}`,
        language: t.lang,
      }));

      const embeddedSubs: TrackOption[] = hls.subtitleTracks.map((t, idx) => ({
        id: `hls_sub_${idx}`,
        label: t.name || t.lang || `Subtitle ${idx + 1}`,
        language: t.lang,
      }));

      const externalSubs: TrackOption[] = host.externalSubtitleKeys().map((k) => ({
        id: k,
        label: k,
        isExternal: true,
      }));

      host.emit({
        qualities,
        audioTracks,
        currentAudioTrackId: hls.audioTrack >= 0 ? String(hls.audioTrack) : 'default',
        subtitleTracks: [...embeddedSubs, ...externalSubs],
      });

      video.play().catch(() => {
        host.emit({ status: 'paused' });
      });
    });

    // A finished playlist (#EXT-X-ENDLIST) is on-demand content: allow seeking and resume.
    hls.on(HlsCtor.Events.LEVEL_LOADED, (_evt, data) => {
      if (!data.details.live && host.snapshot.isLive) {
        host.emit({ isLive: false, seekable: true });
      }
    });

    hls.on(HlsCtor.Events.LEVEL_SWITCHED, (_evt, data) => {
      const lvl = hls.levels[data.level];
      if (lvl) {
        host.emit({
          stats: {
            ...host.snapshot.stats,
            bitrateKbps: Math.round(lvl.bitrate / 1000),
            resolution: lvl.width && lvl.height ? `${lvl.width}x${lvl.height}` : host.snapshot.stats.resolution,
          },
        });
      }
    });

    hls.on(HlsCtor.Events.ERROR, (_evt, data) => {
      if (!data.fatal) return;
      if (data.type === HlsCtor.ErrorTypes.KEY_SYSTEM_ERROR) {
        const detail = `${data.details}${data.error?.message ? `: ${data.error.message}` : ''}`;
        host.fail(explainDrmFailure(`DRM error (${detail}).`), { retriable: false });
      } else if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR) {
        host.fail(`HLS network error while fetching stream segments.${data.response?.code ? ` HTTP ${data.response.code}` : ''}`);
      } else if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) {
        // Try to recover a few times; a stream that keeps failing decode will never recover.
        if (host.allowHlsMediaRecovery()) {
          hls.recoverMediaError();
        } else {
          host.fail('The stream keeps failing to decode (unsupported codec or corrupt data).');
        }
      } else {
        host.fail(`Fatal HLS error: ${data.details}`);
      }
    });
    return;
  }

  // Native HLS fallback (Safari / iOS without MSE)
  if (drm) {
    host.emit({
      status: 'unsupported',
      errorMessage:
        'Protected HLS needs Media Source Extensions, which this browser does not provide for HLS playback.',
    });
    return;
  }

  if (video.canPlayType('application/vnd.apple.mpegurl')) {
    host.emit({ stats: { engineName: 'Native HLS', formatLabel: 'HLS' } });
    video.src = url;
    if (resumeAt && resumeAt > 3) {
      video.addEventListener(
        'loadedmetadata',
        () => {
          if (host.videoEl && resumeAt < host.videoEl.duration - 5) {
            host.videoEl.currentTime = resumeAt;
          }
        },
        { once: true }
      );
    }
    video.play().catch(() => {
      host.emit({ status: 'paused' });
    });
    return;
  }

  host.emit({
    status: 'unsupported',
    errorMessage: 'HLS playback is not supported in this browser.',
  });
}


