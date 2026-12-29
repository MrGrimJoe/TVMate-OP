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

describe('stalker identity and login', () => {
  const run = async (extra: object, profile: (q: URLSearchParams) => object) => {
    const seen: URLSearchParams[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const q = new URL(url).searchParams;
      seen.push(q);
      const action = q.get('action');
      const js = action === 'handshake' ? { token: 't' } : action === 'do_auth' ? true : profile(q);
      return new Response(JSON.stringify({ js }));
    }));
    const result = await testStalkerConnection({ portalUrl: 'https://p.example/portal.php', macAddress: '00:1A:79:00:00:02', ...extra });
    return { result, seen };
  };

  it('invents no device ID unless the source already used one', async () => {
    expect((await run({}, () => ({}))).seen[1].get('device_id')).toBe('');
    clearStalkerSessions();
    expect((await run({ generatedIds: true }, () => ({}))).seen[1].get('device_id')).toHaveLength(64);
  });
  it('logs in when the profile asks for it', async () => {
    const { result, seen } = await run({ username: 'u', password: 'p' }, (q) => ({ status: q.get('auth_second_step') === '1' ? 0 : 2 }));
    expect(result.ok).toBe(true);
    expect(seen.map((q) => q.get('action'))).toEqual(['handshake', 'get_profile', 'do_auth', 'get_profile']);
  });
  it('shows why the portal refused', async () => {
    const { result } = await run({}, () => ({ status: 1, block_msg: 'Expired.<br/>Call us.' }));
    expect(result.message).toMatch(/refused.*Expired\. Call us\./);
  });
});
