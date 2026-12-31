import { isAndroidHost, nativeRequest } from '../platform/host';

/** 3 bytes become 4 characters, so a multiple of 3 keeps every chunk valid base64 on its own. */
const CHUNK = 3 * 256 * 1024;

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/**
 * Hands a file to the user. Browsers and the desktop app download it. An Android WebView ignores download
 * links, so there the app asks where to save and writes the file in pieces.
 */
export async function saveFile(blob: Blob, name: string): Promise<void> {
  const safe = name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'file';
  if (isAndroidHost()) {
    await nativeRequest('saveBegin', { name: safe, mime: blob.type.split(';')[0] || 'application/octet-stream' });
    let ok = false;
    try {
      for (let at = 0; at < blob.size; at += CHUNK) {
        const bytes = new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer());
        await nativeRequest('saveChunk', { data: toBase64(bytes) });
      }
      ok = true;
    } finally {
      await nativeRequest('saveEnd', { ok });
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safe;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
