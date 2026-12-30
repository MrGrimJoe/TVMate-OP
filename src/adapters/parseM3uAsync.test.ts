import { afterEach, expect, it, vi } from 'vitest';
import { parseM3uAsync, WORKER_THRESHOLD } from './parseM3uAsync';

const list = '#EXTM3U\n#EXTINF:-1,One\nhttp://x.tv/one.m3u8\n';
const big = list + '#'.repeat(WORKER_THRESHOLD);
afterEach(() => vi.unstubAllGlobals());

it('parses small playlists in place', async () => {
  expect((await parseM3uAsync(list, 's')).channels).toHaveLength(1);
});

it('falls back when the worker fails to start or errors', async () => {
  vi.stubGlobal('Worker', class { onerror?: () => void; postMessage() { this.onerror!(); } terminate() {} });
  expect((await parseM3uAsync(big, 's')).channels).toHaveLength(1);
  vi.stubGlobal('Worker', class { constructor() { throw new Error('blocked'); } });
  expect((await parseM3uAsync(big, 's')).channels).toHaveLength(1);
});
