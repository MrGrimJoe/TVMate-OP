import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearStalkerSessions, resolveStalkerStream, stalkerEndpointCandidates, testStalkerConnection } from './stalkerAdapter';

afterEach(() => {
  clearStalkerSessions();
  vi.unstubAllGlobals();
});

describe('stalker portal paths', () => {
  it('covers the common layouts and respects an explicit address', () => {
    expect(stalkerEndpointCandidates('http://p.example/c/')).toContain('http://p.example/stalker_portal/server/load.php');
    expect(stalkerEndpointCandidates('http://p.example/x/portal.php')).toEqual(['http://p.example/x/portal.php']);
  });
  it('moves on when a path does not return JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      new Response(url.includes('/stalker_portal/') ? '{"js":{"token":"t"}}' : '<html></html>')
    ));
    const result = await testStalkerConnection({ portalUrl: 'https://p.example/', macAddress: '00:1A:79:00:00:01' } as never);
    expect(result.message).toBe("Handshake and profile verified with the Stalker portal.");
  });
});

describe('stalker recovery', () => {
  it('starts a new session when the token has been dropped', async () => {
    let handshakes = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('action=handshake')) return new Response(`{"js":{"token":"t${++handshakes}"}}`);
      if (url.includes('action=create_link')) {
        return new Response(handshakes === 1 ? 'Authorization failed.' : '{"js":{"cmd":"ffmpeg http://s.example/play?stream=&t=1"}}');
      }
      return new Response('{"js":{}}');
    }));
    const url = await resolveStalkerStream(
      { portalUrl: 'https://p.example/portal.php', macAddress: '00:1a:79:00:00:01' },
      'ffmpeg http://localhost/ch/42'
    );
    expect(handshakes).toBe(2);
    expect(url).toContain('stream=42');
  });
});
