/**
 * The edit, as plain data. No DOM and no codecs here, so the rules are unit tested and the preview and the
 * export cannot disagree about them.
 */
export interface Clip {
  id: string;
  /** Which media this comes from (see `resolveSources`). Splitting keeps the same key. */
  sourceKey: string;
  kind: 'video' | 'image';
  name: string;
  /** Length of the whole source in seconds. Zero for a photo. */
  sourceDuration: number;
  /** Source size as displayed. */
  width: number;
  height: number;
  /** Kept part of the source, in source seconds. For a photo, `out` is how long it is shown. */
  in: number;
  out: number;
  speed: number;
  rotate: 0 | 90 | 180 | 270;
  volume: number;
  /** Kept part of the picture, as fractions of the source. */
  crop?: { x: number; y: number; w: number; h: number };
}

export type Aspect = 'original' | '16:9' | '9:16' | '1:1' | '4:5';
export type Fit = 'fit' | 'fill';
export interface Look { brightness: number; contrast: number; saturation: number }
export interface Caption { text: string; position: 'top' | 'middle' | 'bottom'; /** Where it was dragged to, 0 to 1. Overrides `position`. */ y?: number }
export interface Project {
  clips: Clip[];
  aspect: Aspect;
  fit: Fit;
  look: Look;
  caption: Caption;
}

export const MIN_CLIP = 0.2;
export const PHOTO_SECONDS = 4;
export const SPEEDS = [0.5, 1, 1.5, 2, 4] as const;

export const emptyProject = (): Project => ({
  clips: [],
  aspect: 'original',
  fit: 'fit',
  look: { brightness: 1, contrast: 1, saturation: 1 },
  caption: { text: '', position: 'bottom' },
});

let counter = 0;
export const clipId = () => `clip_${Date.now().toString(36)}_${(counter++).toString(36)}`;

export function makeClip(
  src: Pick<Clip, 'sourceKey' | 'kind' | 'name' | 'sourceDuration' | 'width' | 'height'>
): Clip {
  return {
    ...src,
    id: clipId(),
    in: 0,
    out: src.kind === 'image' ? PHOTO_SECONDS : src.sourceDuration,
    speed: 1,
    rotate: 0,
    volume: 1,
  };
}

/** Seconds the clip takes in the finished video. */
export const clipLength = (c: Clip): number => (c.out - c.in) / (c.kind === 'image' ? 1 : c.speed);
export const totalLength = (clips: Clip[]): number => clips.reduce((n, c) => n + clipLength(c), 0);

/** The clip showing at a moment of the finished video, and the matching moment in its source. */
export function locate(clips: Clip[], time: number): { index: number; clip: Clip; sourceTime: number; start: number } | null {
  if (!clips.length) return null;
  let start = 0;
  for (let index = 0; index < clips.length; index++) {
    const clip = clips[index];
    const length = clipLength(clip);
    if (time < start + length || index === clips.length - 1) {
      const into = Math.min(Math.max(time - start, 0), length);
      const speed = clip.kind === 'image' ? 1 : clip.speed;
      return { index, clip, sourceTime: clip.in + into * speed, start };
    }
    start += length;
  }
  return null;
}

/** Cuts the clip under `time` in two. Returns the same array when there is nothing sensible to cut. */
export function splitAt(clips: Clip[], time: number): Clip[] {
  const at = locate(clips, time);
  if (!at) return clips;
  const { clip, sourceTime, index } = at;
  if (sourceTime - clip.in < MIN_CLIP || clip.out - sourceTime < MIN_CLIP) return clips;
  const first: Clip = { ...clip, out: sourceTime };
  const second: Clip = { ...clip, id: clipId(), in: sourceTime };
  if (clip.kind === 'image') {
    second.out = clip.out - sourceTime;
    second.in = 0;
  }
  return [...clips.slice(0, index), first, second, ...clips.slice(index + 1)];
}

export function trim(clip: Clip, side: 'in' | 'out', value: number): Clip {
  if (clip.kind === 'image') return { ...clip, out: Math.min(60, Math.max(MIN_CLIP, value)) };
  const max = clip.sourceDuration;
  return side === 'in'
    ? { ...clip, in: Math.min(Math.max(0, value), clip.out - MIN_CLIP) }
    : { ...clip, out: Math.max(Math.min(max, value), clip.in + MIN_CLIP) };
}

export function move(clips: Clip[], id: string, by: -1 | 1): Clip[] {
  const from = clips.findIndex((c) => c.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= clips.length) return clips;
  const next = [...clips];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Size of the finished video: taken from the first clip, never upscaled past `maxSide`. Encoders need even numbers. */
export function outputSize(project: Project, maxSide = 1920): { width: number; height: number } {
  const first = project.clips[0];
  let w = first?.width || 1280;
  let h = first?.height || 720;
  if (first?.crop) [w, h] = [w * first.crop.w, h * first.crop.h];
  if (first && first.rotate % 180 !== 0) [w, h] = [h, w];
  if (project.aspect !== 'original') {
    const [aw, ah] = project.aspect.split(':').map(Number);
    const ratio = aw / ah;
    const long = Math.max(w, h);
    [w, h] = ratio >= 1 ? [long, long / ratio] : [long * ratio, long];
  }
  const scale = Math.min(1, maxSide / Math.max(w, h));
  return { width: even(w * scale), height: even(h * scale) };
}

/** Where to draw a source (before rotation) so that, once turned, it fits or fills the frame. */
export function placement(
  srcW: number, srcH: number, rotate: Clip['rotate'], outW: number, outH: number, fit: Fit
): { width: number; height: number } {
  const turned = rotate % 180 !== 0;
  const w = turned ? srcH : srcW;
  const h = turned ? srcW : srcH;
  const scale = (fit === 'fill' ? Math.max : Math.min)(outW / w, outH / h);
  return { width: srcW * scale, height: srcH * scale };
}

export const filterString = (l: Look): string =>
  l.brightness === 1 && l.contrast === 1 && l.saturation === 1
    ? 'none'
    : `brightness(${l.brightness}) contrast(${l.contrast}) saturate(${l.saturation})`;
