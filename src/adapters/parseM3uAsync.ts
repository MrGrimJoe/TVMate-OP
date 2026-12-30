import { hasNativeHost } from '../platform/host';
import { parseM3uPlaylist, type M3uParseResult } from './m3uAdapter';

/** Below this, starting a worker costs more than parsing in place. */
export const WORKER_THRESHOLD = 1_000_000;

/**
 * Reads large playlists off the main thread so the screen does not freeze.
 * Falls back to parsing in place where a worker cannot start (some packaged TV apps).
 */
export function parseM3uAsync(content: string, sourceId: string): Promise<M3uParseResult> {
  const keepHeaders = hasNativeHost();
  const here = () => new Promise<M3uParseResult>((resolve) => resolve(parseM3uPlaylist(content, sourceId, keepHeaders)));
  if (typeof Worker === 'undefined' || !content || content.length < WORKER_THRESHOLD) return here();

  let worker: Worker;
  try {
    worker = new Worker(new URL('./m3u.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return here();
  }
  return new Promise((resolve, reject) => {
    const done = () => worker.terminate();
    worker.onmessage = (e: MessageEvent<{ ok: boolean; result?: M3uParseResult; error?: string }>) => {
      done();
      if (e.data.ok) resolve(e.data.result!);
      else reject(new Error(e.data.error));
    };
    worker.onerror = () => {
      done();
      here().then(resolve, reject);
    };
    worker.postMessage({ content, sourceId, keepHeaders });
  });
}
