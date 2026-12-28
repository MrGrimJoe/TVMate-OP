import { beforeAll, describe, expect, it, vi } from 'vitest';

const LINKS = [
  'http://h.example/live/a.m3u8', 'https://h.example/a.mpd', 'http://h.example/v.mp4', 'http://h.example/v.mkv', 'http://h.example/s.ts',
  'http://h.example:8080/live/u/p/1.ts', 'rtsp://10.0.0.5/s', 'rtmp://h.example/live/k', 'udp://@239.0.0.1:1234', 'rtp://239.0.0.1:5004',
  'srt://h.example:9000', 'http://h.example/list.m3u', 'http://h.example:8080/get.php?username=u&password=p&type=m3u_plus',
  'http://h.example/xmltv.xml', 'http://h.example/a.mp3', 'https://youtu.be/dQw4w9WgXcQ',
];

describe('every kind of link inside a native app', () => {
  let detect: typeof import('../links/detect');
  beforeAll(async () => {
    const bridge: any = {
      onmessage: null,
      postMessage: (raw: string) => queueMicrotask(() => bridge.onmessage({ data: JSON.stringify({ id: JSON.parse(raw).id, ok: true, data: { isTv: false } }) })),
    };
    vi.resetModules();
    vi.stubGlobal('window', { tvmateNative: bridge, fetch: vi.fn(), location: { origin: 'https://app.example', protocol: 'https:' } });
    await (await import('./host')).initNativeHost();
    detect = await import('../links/detect');
  });

  it.each(LINKS)('accepts %s', (link) => {
    const found = detect.detectLink(link, { pageProtocol: 'https:' });
    expect(found.valid).toBe(true);
    expect(found.action).not.toBe('needs_gateway');
    expect(found.requirements.filter((r) => r.level === 'blocker')).toEqual([]);
    console.log(`${link} -> ${found.action} (${found.format})`);
  });
});
