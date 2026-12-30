import { parseM3uPlaylist } from './m3uAdapter';

self.onmessage = (e: MessageEvent<{ content: string; sourceId: string; keepHeaders: boolean }>) => {
  const { content, sourceId, keepHeaders } = e.data;
  try {
    self.postMessage({ ok: true, result: parseM3uPlaylist(content, sourceId, keepHeaders) });
  } catch (err) {
    self.postMessage({ ok: false, error: err instanceof Error ? err.message : 'The playlist could not be read.' });
  }
};
