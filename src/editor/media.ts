/** Reading a file's size, length and a small picture of it. Loaded on demand: it brings Mediabunny with it. */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';

export interface MediaInfo {
  kind: 'video' | 'image';
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  poster?: string;
}

const POSTER_SIDE = 320;

function toPoster(source: CanvasImageSource, width: number, height: number): string | undefined {
  const scale = Math.min(1, POSTER_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.7);
}

export async function probeMedia(blob: Blob, isImage = blob.type.startsWith('image/')): Promise<MediaInfo> {
  if (isImage) {
    const bitmap = await createImageBitmap(blob).catch(() => {
      throw new Error('This picture format cannot be opened here.');
    });
    const info: MediaInfo = {
      kind: 'image', duration: 0, width: bitmap.width, height: bitmap.height, hasAudio: false,
      poster: toPoster(bitmap, bitmap.width, bitmap.height),
    };
    bitmap.close();
    return info;
  }

  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack().catch(() => null);
    if (!video) throw new Error('No video was found in this file.');
    const first = await video.getFirstTimestamp();
    const info: MediaInfo = {
      kind: 'video',
      duration: Math.max(0, (await video.computeDuration()) - first),
      width: await video.getDisplayWidth(),
      height: await video.getDisplayHeight(),
      hasAudio: (await input.getPrimaryAudioTrack()) !== null,
    };
    if (await video.canDecode()) {
      // A moment in, because first frames are often black.
      const frame = await new CanvasSink(video).getCanvas(first + Math.min(0.5, info.duration / 4));
      if (frame) info.poster = toPoster(frame.canvas, frame.canvas.width, frame.canvas.height);
    }
    return info;
  } finally {
    input.dispose();
  }
}
