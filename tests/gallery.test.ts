// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localDb } from '../src/db/indexedDb';
import { saveFile, toBase64 } from '../src/gallery/saveFile';
import { idbGalleryStore, kindOfFile, type GalleryItem } from '../src/gallery/store';
import { planNavigation, deriveCapabilities } from '../src/media/capabilities';

const item = (id: string, addedAt: number): GalleryItem => ({
  id, name: id, kind: 'video', mime: 'video/mp4', bytes: 3, addedAt, duration: 1, width: 2, height: 2,
});

afterEach(() => {
  delete window.tvmateNative;
  vi.restoreAllMocks();
});

describe('gallery storage', () => {
  it('lists newest first, keeps the file, and removes both', async () => {
    await idbGalleryStore.add(item('a', 1), new Blob(['aaa']));
    await idbGalleryStore.add(item('b', 2), new Blob(['bbb']));
    expect((await idbGalleryStore.list()).map((i) => i.id)).toEqual(['b', 'a']);
    expect(await idbGalleryStore.getBlob('a')).toBeDefined();
    await idbGalleryStore.remove('a');
    expect((await idbGalleryStore.list()).map((i) => i.id)).toEqual(['b']);
    expect(await idbGalleryStore.getBlob('a')).toBeUndefined();
  });

  it('is emptied by a full reset', async () => {
    await idbGalleryStore.add(item('c', 3), new Blob(['c']));
    await localDb.clearAllData();
    expect(await idbGalleryStore.list()).toEqual([]);
    expect(await idbGalleryStore.getBlob('c')).toBeUndefined();
  });

  it('recognises files by type or name, since Android often sends no type', () => {
    expect(kindOfFile({ name: 'a.MKV', type: '' })).toBe('video');
    expect(kindOfFile({ name: 'a', type: 'image/png' })).toBe('image');
    expect(kindOfFile({ name: 'a.ts', type: 'text/vnd.trolltech.linguist' })).toBe('video');
    expect(kindOfFile({ name: 'a.pdf', type: 'application/pdf' })).toBeNull();
  });

  it('adds Gallery to the navigation only when it holds something', () => {
    const cap = deriveCapabilities({ channels: [], vod: [], series: [], cameras: [], epg: [], favorites: [], history: [] });
    expect(planNavigation(cap).primary).not.toContain('gallery');
    expect(planNavigation(cap, { gallery: 1 }).primary).toContain('gallery');
  });
});

describe('saving on Android', () => {
  const host = (fail?: string) => {
    const sent: Array<Record<string, any>> = [];
    window.tvmateNative = {
      onmessage: null,
      postMessage(raw) {
        const msg = JSON.parse(raw);
        sent.push(msg);
        const ok = msg.type !== fail;
        queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ id: msg.id, ok, data: {}, error: ok ? undefined : 'no' }) }));
      },
    };
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Android');
    return sent;
  };
  const connect = async () => {
    const { initNativeHost } = await import('../src/platform/host');
    const fetchBefore = window.fetch;
    await initNativeHost();
    window.fetch = fetchBefore;
  };

  it('sends the file in pieces that join back exactly', async () => {
    const sent = host();
    await connect();
    const bytes = new Uint8Array(2_000_000).map((_, i) => i % 251);
    await saveFile(new Blob([bytes], { type: 'video/mp4' }), 'my/video.mp4');
    expect(sent.find((m) => m.type === 'saveBegin')).toMatchObject({ name: 'my video.mp4', mime: 'video/mp4' });
    const joined = Buffer.concat(sent.filter((m) => m.type === 'saveChunk').map((m) => Buffer.from(m.data, 'base64')));
    expect(joined.equals(Buffer.from(bytes))).toBe(true);
    expect(sent.at(-1)).toMatchObject({ type: 'saveEnd', ok: true });
  });

  it('tells the app to discard a half written file', async () => {
    const sent = host('saveChunk');
    await connect();
    await expect(saveFile(new Blob(['abc']), 'a.mp4')).rejects.toThrow();
    expect(sent.at(-1)).toMatchObject({ type: 'saveEnd', ok: false });
  });

  it('encodes bytes as base64', () => {
    expect(toBase64(new Uint8Array([104, 105]))).toBe('aGk=');
  });
});
