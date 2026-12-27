import { describe, expect, it, vi } from 'vitest';

describe('http inside a native wrapper', () => {
  it('is blocked in a browser but not in a wrapper with native fetch', async () => {
    const { isMixedContent } = await import('../net/diagnose');
    expect(isMixedContent('http://provider.example/list.m3u', 'https:')).toBe(true);

    vi.resetModules();
    const bridge: any = {
      onmessage: null,
      postMessage: (raw: string) => queueMicrotask(() => bridge.onmessage({ data: JSON.stringify({ id: JSON.parse(raw).id, ok: true, data: { isTv: false } }) })),
    };
    vi.stubGlobal('window', { tvmateNative: bridge, fetch: vi.fn(), location: { origin: 'https://app.example' } });
    const host = await import('./host');
    await host.initNativeHost();
    const wrapped = await import('../net/diagnose');
    expect(wrapped.isMixedContent('http://provider.example/list.m3u', 'https:')).toBe(false);
    vi.unstubAllGlobals();
  });
});
