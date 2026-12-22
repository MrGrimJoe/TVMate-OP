/**
 * MPEG-TS and FLV over HTTP, played through Media Source Extensions by mpegts.js.
 * The library is large and rarely needed, so it is loaded only when one of these links is opened.
 */
export interface MpegtsHandle {
  destroy(): void;
}

export interface MpegtsOptions {
  url: string;
  type: 'mpegts' | 'flv';
  isLive: boolean;
  video: HTMLVideoElement;
  onError: (reason: string) => void;
}

export async function startMpegts(opts: MpegtsOptions): Promise<MpegtsHandle> {
  const mod = await import('mpegts.js');
  const mpegts = mod.default;
  if (!mpegts.isSupported()) {
    throw new Error('This browser cannot play MPEG-TS or FLV (Media Source Extensions are missing).');
  }
  const player = mpegts.createPlayer(
    { type: opts.type, url: opts.url, isLive: opts.isLive, cors: true },
    {
      enableWorker: true,
      // Live feeds drift behind real time; let the player catch up instead of buffering without limit.
      liveBufferLatencyChasing: opts.isLive,
      liveBufferLatencyMaxLatency: 8,
      liveBufferLatencyMinRemain: 1,
      autoCleanupSourceBuffer: true,
    }
  );
  player.attachMediaElement(opts.video);
  player.on(mpegts.Events.ERROR, (type: string, detail: string, info?: { msg?: string }) => {
    opts.onError(`${type}: ${info?.msg || detail}`);
  });
  player.load();
  try {
    await opts.video.play();
  } catch (err) {
    // Autoplay can be blocked; the player is still attached and the person can press play.
    if (!(err instanceof DOMException && err.name === 'NotAllowedError')) throw err;
  }
  return {
    destroy() {
      try {
        player.pause();
        player.unload();
        player.detachMediaElement();
        player.destroy();
      } catch {
        // Already torn down.
      }
    },
  };
}

/**
 * Xtream-style provider addresses end in `.ts`, but nearly every provider also serves the same stream as
 * HLS under the same path. Used as a one-time fallback when the .ts stream cannot start.
 */
export function hlsTwinOfTs(url: string): string | null {
  try {
    const u = new URL(url);
    if (!/\.ts$/i.test(u.pathname) || !/\/(live|movie|series)\/[^/]+\/[^/]+\/\d+\.ts$/i.test(u.pathname)) return null;
    u.pathname = u.pathname.replace(/\.ts$/i, '.m3u8');
    return u.toString();
  } catch {
    return null;
  }
}
