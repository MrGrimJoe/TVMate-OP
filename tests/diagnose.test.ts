import { describe, expect, it, vi } from 'vitest';
import {
  assertNotMixedContent,
  explainFetchError,
  isLoopbackHost,
  isMixedContent,
  NetworkProblem,
  probeUrl,
  secureVariant,
} from '../src/net/diagnose';

describe('mixed content detection', () => {
  it('flags http on an https page and spares https and loopback', () => {
    expect(isMixedContent('http://provider.example:8080/player_api.php', 'https:')).toBe(true);
    expect(isMixedContent('https://provider.example/x', 'https:')).toBe(false);
    expect(isMixedContent('http://localhost:8554/x', 'https:')).toBe(false);
    expect(isMixedContent('http://127.0.0.1/x', 'https:')).toBe(false);
    expect(isMixedContent('http://provider.example/x', 'http:')).toBe(false);
  });

  it('knows loopback hosts', () => {
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('cam.localhost')).toBe(true);
    expect(isLoopbackHost('127.4.5.6')).toBe(true);
    expect(isLoopbackHost('[::1]')).toBe(true);
    expect(isLoopbackHost('192.168.1.20')).toBe(false);
  });

  it('proposes the https twin and drops an explicit :80', () => {
    expect(secureVariant('http://a.example/p?x=1')).toBe('https://a.example/p?x=1');
    expect(secureVariant('http://a.example:80/p')).toBe('https://a.example/p');
    expect(secureVariant('http://a.example:8080/p')).toBe('https://a.example:8080/p');
    expect(secureVariant('https://a.example/p')).toBeUndefined();
  });

  it('throws a typed problem with the secure address attached, and hides credentials in the message', () => {
    try {
      assertNotMixedContent('http://p.example/live/bob/hunter2/5.m3u8', 'Live streams');
      throw new Error('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(NetworkProblem);
      const p = err as NetworkProblem;
      expect(p.code).toBe('mixed_content');
      expect(p.secureUrl).toBe('https://p.example/live/bob/hunter2/5.m3u8');
      expect(p.message).not.toContain('hunter2');
    }
  });
});

describe('explainFetchError', () => {
  it('maps timeouts and passes typed problems through', () => {
    const t = explainFetchError(new DOMException('x', 'TimeoutError'), 'https://a.example', 'Playlist');
    expect(t.code).toBe('timeout');
    const again = explainFetchError(t, 'https://a.example', 'Playlist');
    expect(again).toBe(t);
  });

  it('falls back to a blocked-or-unreachable explanation for opaque fetch failures', () => {
    const p = explainFetchError(new TypeError('Failed to fetch'), 'https://a.example/p', 'Playlist');
    expect(p.code).toBe('blocked_or_unreachable');
    expect(p.message).toMatch(/CORS/);
  });
});

function fakeFetch(plan: Record<string, 'down' | 'opaque-only' | number>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const mode = init?.mode ?? 'cors';
    const rule = plan[url];
    if (rule === undefined || rule === 'down') throw new TypeError('Failed to fetch');
    if (rule === 'opaque-only') {
      if (mode === 'cors') throw new TypeError('Failed to fetch');
      return new Response(null, { status: 200 });
    }
    return new Response('ok', { status: rule });
  }) as unknown as typeof fetch;
}

describe('probeUrl', () => {
  it('passes a healthy https address through every step', async () => {
    const r = await probeUrl('https://a.example/x.m3u', { fetchImpl: fakeFetch({ 'https://a.example/x.m3u': 200 }), protocolOfPage: 'https:' });
    expect(r.verdict).toBe('ok');
    expect(r.steps.map((s) => s.id)).toEqual(['address', 'secure', 'server', 'cors', 'response']);
    expect(r.steps.every((s) => s.state === 'pass')).toBe(true);
  });

  it('tells apart a server that is down from one that blocks CORS', async () => {
    const down = await probeUrl('https://a.example/x', { fetchImpl: fakeFetch({}), protocolOfPage: 'https:' });
    expect(down.verdict).toBe('unreachable');
    const cors = await probeUrl('https://a.example/x', { fetchImpl: fakeFetch({ 'https://a.example/x': 'opaque-only' }), protocolOfPage: 'https:' });
    expect(cors.verdict).toBe('cors_blocked');
    expect(cors.steps.find((s) => s.id === 'cors')?.state).toBe('fail');
  });

  it('reports HTTP errors with the status', async () => {
    const r = await probeUrl('https://a.example/x', { fetchImpl: fakeFetch({ 'https://a.example/x': 403 }), protocolOfPage: 'https:' });
    expect(r.verdict).toBe('http_error');
    expect(r.httpStatus).toBe(403);
    expect(r.summary).toMatch(/credentials/);
  });

  it('reports mixed content without touching the blocked address, and tests the https twin', async () => {
    const f = fakeFetch({ 'https://a.example:8080/x': 200 });
    const r = await probeUrl('http://a.example:8080/x', { fetchImpl: f, protocolOfPage: 'https:' });
    expect(r.verdict).toBe('mixed_content');
    expect(r.secureAlternative).toEqual({ url: 'https://a.example:8080/x', works: true });
    expect((f as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]))).toEqual(['https://a.example:8080/x']);
  });

  it('says so when the https twin does not answer either', async () => {
    const r = await probeUrl('http://a.example/x', { fetchImpl: fakeFetch({}), protocolOfPage: 'https:' });
    expect(r.verdict).toBe('mixed_content');
    expect(r.secureAlternative?.works).toBe(false);
    expect(r.summary).toMatch(/gateway/);
  });

  it('does not try to fetch protocols a browser cannot, and rejects malformed input', async () => {
    const f = fakeFetch({});
    expect((await probeUrl('rtsp://cam.local/stream1', { fetchImpl: f })).verdict).toBe('ok');
    expect((await probeUrl('not a url', { fetchImpl: f })).verdict).toBe('invalid');
    expect(f).not.toHaveBeenCalled();
  });
});
