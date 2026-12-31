import { hasNativeHost, nativeRequest } from '../platform/host';

interface Found { id: string; name: string; mime: string; size: number; date: number; folder?: string }

const SEEN = 'tvmate-device-media';

/**
 * Copies the newest photos and videos on the device into the gallery, through the wrapper.
 * Each file is taken once, so something deleted from the gallery stays deleted.
 */
export async function syncDeviceMedia(add: (file: File, folder?: string) => Promise<string[]>): Promise<void> {
  if (!hasNativeHost()) return;
  const { items } = await nativeRequest<{ items: Found[] }>('mediaList');
  const seen = new Set<string>(JSON.parse(localStorage.getItem(SEEN) ?? '[]'));
  for (const found of items) {
    const key = `${found.id}:${found.size}`;
    if (seen.has(key)) continue;
    const parts: BlobPart[] = [];
    for (let offset = 0, done = false; !done; ) {
      const chunk = await nativeRequest<{ data: string; done: boolean }>('mediaRead', { media: found.id, offset });
      const bytes = Uint8Array.from(atob(chunk.data), (c) => c.charCodeAt(0));
      parts.push(bytes);
      offset += bytes.length;
      done = chunk.done || !bytes.length;
    }
    const problems = await add(new File(parts, found.name, { type: found.mime, lastModified: found.date }), found.folder);
    if (problems.length) continue;
    seen.add(key);
    localStorage.setItem(SEEN, JSON.stringify([...seen]));
  }
}
