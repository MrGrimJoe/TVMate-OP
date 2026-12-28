import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearStalkerSessions, stalkerEndpointCandidates, testStalkerConnection } from './stalkerAdapter';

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
