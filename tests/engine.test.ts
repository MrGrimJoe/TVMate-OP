// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineHost } from '../src/player/engines/host';
import { PlaybackEngine, type PlaybackSnapshot } from '../src/player/PlaybackEngine';
import type { PlaybackTarget } from '../src/types/media';

const startHls = vi.hoisted(() => vi.fn());
const startDash = vi.hoisted(() => vi.fn());
const startMpegts = vi.hoisted(() => vi.fn());
vi.mock('../src/player/engines/hls', () => ({ startHls }));
vi.mock('../src/player/engines/dash', () => ({ startDash }));
vi.mock('../src/player/engines/mpegts', async (orig) => ({ ...(await orig<typeof import('../src/player/engines/mpegts')>()), startMpegts }));

const target = (over: Partial<PlaybackTarget> = {}): PlaybackTarget => ({
  id: 't1', kind: 'direct', sourceId: 'direct_link', title: 'Test', streamUrl: 'https://cdn.example/live/index.m3u8', isLive: true, ...over,
});

function makeEngine() {
  const engine = new PlaybackEngine();
  const video = document.createElement('video');
  video.play = vi.fn().mockResolvedValue(undefined);
  video.pause = vi.fn();
  engine.attachVideoElement(video);
  let last: PlaybackSnapshot | undefined;
  const history: string[] = [];
  engine.subscribe((s) => {
    last = s;
    if (history.at(-1) !== s.status) history.push(s.status);
  });
  return { engine, video, snap: () => last!, history };
}

beforeEach(() => {
  vi.useFakeTimers();
  startHls.mockReset().mockResolvedValue(undefined);
  startDash.mockReset().mockResolvedValue(undefined);
  startMpegts.mockReset().mockResolvedValue({ destroy: vi.fn() });
});
afterEach(() => vi.useRealTimers());

describe('formats that need no <video> engine', () => {
  it.each([
    ['mjpeg', 'https://cam.example/video.mjpg', 'MJPEG'],
    ['snapshot', 'https://cam.example/shot.jpg', 'Snapshot'],
    ['embed', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', 'Embed'],
  ] as const)('%s is handed to the screen as playing, with its own engine name', async (format, url, name) => {
    const { engine, snap } = makeEngine();
    await engine.load(target({ streamUrl: url, formatHint: format, isLive: format !== 'embed' }));
    expect(snap().status).toBe('playing');
    expect(snap().stats.engineName).toBe(name);
    expect(startHls).not.toHaveBeenCalled();
  });
});

describe('gateway protocols', () => {
  it.each(['rtsp://u:p@10.0.0.5/stream1', 'rtmp://live.example/app/key', 'srt://host:9000'])('%s asks for a gateway when none is set', async (url) => {
    const { engine, snap } = makeEngine();
    await engine.load(target({ streamUrl: url }));
    expect(snap().status).toBe('gateway_required');
  });

  it('plays the gateway address instead, as HLS when it is an m3u8', async () => {
    const { engine } = makeEngine();
    await engine.load(target({ streamUrl: 'rtsp://10.0.0.5/stream1', gatewayUrl: 'https://gw.example/api/stream.m3u8?src=door' }));
    expect(startHls).toHaveBeenCalledTimes(1);
    expect(startHls.mock.calls[0][1]).toBe('https://gw.example/api/stream.m3u8?src=door');
  });

  it('refuses playlists and guides instead of trying to decode them', async () => {
    const { engine, snap } = makeEngine();
    await engine.load(target({ streamUrl: 'https://x.example/list.pls', formatHint: 'pls_playlist' }));
    expect(snap().status).toBe('unsupported');
  });
});

describe('reconnecting', () => {
  it('retries a failing live stream three times with growing waits, then gives up', async () => {
    const { engine, snap } = makeEngine();
    startHls.mockImplementation(async (host: EngineHost) => host.fail('Network error.'));
    await engine.load(target());
    expect(snap().status).toBe('reconnecting');
    expect(snap().reconnectAttempt).toBe(1);

    await vi.advanceTimersByTimeAsync(2000);
    expect(snap().reconnectAttempt).toBe(2);
    await vi.advanceTimersByTimeAsync(4000);
    expect(snap().reconnectAttempt).toBe(3);
    await vi.advanceTimersByTimeAsync(6000);
    expect(snap().status).toBe('failed');
    expect(startHls).toHaveBeenCalledTimes(4); // the first try plus three reconnects
    await vi.advanceTimersByTimeAsync(60_000);
    expect(startHls).toHaveBeenCalledTimes(4); // and then it stops for good
  });

  it('does not stack timers when errors arrive in a burst', async () => {
    const { engine } = makeEngine();
    startHls.mockImplementation(async (host: EngineHost) => { host.fail('a'); host.fail('b'); host.fail('c'); });
    await engine.load(target());
    await vi.advanceTimersByTimeAsync(2000);
    expect(startHls).toHaveBeenCalledTimes(2);
  });

  it('retries on-demand video too, but never errors marked not retriable', async () => {
    const vod = makeEngine();
    startHls.mockImplementation(async (host: EngineHost) => host.fail('boom'));
    await vod.engine.load(target({ isLive: false }));
    expect(vod.snap().status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(vod.snap().status).toBe('failed');

    const drm = makeEngine();
    startHls.mockImplementation(async (host: EngineHost) => host.fail('licence refused', { retriable: false }));
    await drm.engine.load(target());
    expect(drm.snap().status).toBe('failed');
  });

  it('stops the reconnect timer when the engine is stopped or destroyed', async () => {
    const { engine } = makeEngine();
    startHls.mockImplementation(async (host: EngineHost) => host.fail('boom'));
    await engine.load(target());
    engine.destroy();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(startHls).toHaveBeenCalledTimes(1);
  });
});

describe('stale loads', () => {
  it('lets a loader know it has been replaced, so slow work from the old stream bails out', async () => {
    const { engine } = makeEngine();
    const seen: Array<{ host: EngineHost; token: number }> = [];
    startHls.mockImplementation(async (host: EngineHost, _u: string, _v: HTMLVideoElement, token: number) => { seen.push({ host, token }); });
    await engine.load(target({ streamUrl: 'https://a.example/a.m3u8' }));
    await engine.load(target({ streamUrl: 'https://b.example/b.m3u8' }));
    const [a, b] = seen;
    expect(a.host.isCurrent(a.token)).toBe(false);
    expect(b.host.isCurrent(b.token)).toBe(true);
    engine.destroy();
    expect(b.host.isCurrent(b.token)).toBe(false);
  });

  it('ignores load requests after destroy', async () => {
    const { engine } = makeEngine();
    engine.destroy();
    await engine.load(target());
    expect(startHls).not.toHaveBeenCalled();
  });

  it('allows three decode recoveries per load and resets them on the next load', async () => {
    const { engine } = makeEngine();
    let host!: EngineHost;
    startHls.mockImplementation(async (h: EngineHost) => { host = h; });
    await engine.load(target());
    expect([host.allowHlsMediaRecovery(), host.allowHlsMediaRecovery(), host.allowHlsMediaRecovery(), host.allowHlsMediaRecovery()]).toEqual([true, true, true, false]);
    await engine.load(target());
    expect(host.allowHlsMediaRecovery()).toBe(true);
  });
});

describe('MPEG-TS', () => {
  const xtream = 'https://p.example/live/user/pass/77.ts';

  it('starts mpegts.js for .ts streams', async () => {
    const { engine, snap } = makeEngine();
    await engine.load(target({ streamUrl: xtream, formatHint: 'mpegts' }));
    expect(startMpegts).toHaveBeenCalledTimes(1);
    expect(startMpegts.mock.calls[0][0]).toMatchObject({ url: xtream, type: 'mpegts', isLive: true });
    expect(snap().stats.engineName).toBe('MPEG-TS');
  });

  it('falls back once to the HLS twin of an Xtream .ts address when the stream will not start', async () => {
    const { engine } = makeEngine();
    let fail!: (reason: string) => void;
    startMpegts.mockImplementation(async (o: { onError: (r: string) => void }) => { fail = o.onError; return { destroy: vi.fn() }; });
    await engine.load(target({ streamUrl: xtream, formatHint: 'mpegts' }));
    fail('NetworkError: HTTP 404');
    await vi.advanceTimersByTimeAsync(0);
    expect(startHls).toHaveBeenCalledTimes(1);
    expect(startHls.mock.calls[0][1]).toBe('https://p.example/live/user/pass/77.m3u8');
  });

  it('offers the HLS fallback again for the next channel the person opens', async () => {
    const { engine } = makeEngine();
    let fail!: (reason: string) => void;
    startMpegts.mockImplementation(async (o: { onError: (r: string) => void }) => { fail = o.onError; return { destroy: vi.fn() }; });
    await engine.load(target({ streamUrl: xtream, formatHint: 'mpegts' }));
    fail('first channel failed');
    await vi.advanceTimersByTimeAsync(0);
    await engine.load(target({ id: 't2', streamUrl: 'https://p.example/live/user/pass/88.ts', formatHint: 'mpegts' }));
    fail('second channel failed');
    await vi.advanceTimersByTimeAsync(0);
    expect(startHls.mock.calls.map((c) => c[1])).toEqual(['https://p.example/live/user/pass/77.m3u8', 'https://p.example/live/user/pass/88.m3u8']);
  });

  it('does not invent an HLS address for an ordinary .ts link', async () => {
    const { engine, snap } = makeEngine();
    let fail!: (reason: string) => void;
    startMpegts.mockImplementation(async (o: { onError: (r: string) => void }) => { fail = o.onError; return { destroy: vi.fn() }; });
    await engine.load(target({ streamUrl: 'https://cdn.example/stream.ts', formatHint: 'mpegts' }));
    fail('NetworkError');
    expect(startHls).not.toHaveBeenCalled();
    expect(snap().status).toBe('reconnecting');
  });

  it('reports a loader that cannot start', async () => {
    const { engine, snap } = makeEngine();
    startMpegts.mockRejectedValue(new Error('This browser cannot play MPEG-TS'));
    vi.useFakeTimers();
    await engine.load(target({ streamUrl: 'https://cdn.example/stream.ts', formatHint: 'mpegts', isLive: false }));
    await vi.advanceTimersByTimeAsync(20_000);
    vi.useRealTimers();
    expect(snap().status).toBe('failed');
    expect(snap().errorMessage).toMatch(/cannot play MPEG-TS/);
  });
});
