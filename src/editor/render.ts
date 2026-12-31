/** Turns a project into one video file, on this device, with the browser's own encoders (WebCodecs). */
import {
  ALL_FORMATS, AudioBufferSink, AudioBufferSource, BlobSource, BufferTarget, CanvasSink, CanvasSource,
  getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, Input, Mp4OutputFormat, Output, QUALITY_HIGH,
  WebMOutputFormat, type AudioCodec, type VideoCodec, type WrappedCanvas,
} from 'mediabunny';
import { drawFrame } from './draw';
import { clipLength, outputSize, totalLength, type Clip, type Project } from './timeline';

export const FPS = 30;
const RATE = 48_000;

export interface RenderResult { blob: Blob; extension: 'mp4' | 'webm'; duration: number }
export interface RenderOptions {
  maxSide?: number;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

interface OpenedClip {
  clip: Clip;
  input?: Input;
  video?: CanvasSink;
  videoStart: number;
  audio?: AudioBufferSink;
  audioStart: number;
  image?: ImageBitmap;
}

async function open(clip: Clip, blob: Blob): Promise<OpenedClip> {
  if (clip.kind === 'image') return { clip, image: await createImageBitmap(blob), videoStart: 0, audioStart: 0 };
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || !(await video.canDecode())) throw new Error(`This device cannot read the video in "${clip.name}".`);
    const audio = await input.getPrimaryAudioTrack();
    if (audio && clip.volume > 0 && !(await audio.canDecode())) {
      throw new Error(`This device cannot read the sound in "${clip.name}". Turn its volume off to export without it.`);
    }
    return {
      clip,
      input,
      video: new CanvasSink(video, { poolSize: 2 }),
      videoStart: await video.getFirstTimestamp(),
      audio: audio && clip.volume > 0 ? new AudioBufferSink(audio) : undefined,
      audioStart: audio ? await audio.getFirstTimestamp() : 0,
    };
  } catch (error) {
    input.dispose();
    throw error;
  }
}

/** MP4 where the device can make H.264 and AAC, otherwise WebM. */
async function pickFormat(width: number, height: number, withAudio: boolean) {
  const size = { width, height };
  const avc = await getFirstEncodableVideoCodec(['avc'], size);
  const aac = withAudio ? await getFirstEncodableAudioCodec(['aac']) : null;
  if (avc && (!withAudio || aac)) {
    return { format: new Mp4OutputFormat({ fastStart: 'in-memory' }), video: avc as VideoCodec, audio: aac as AudioCodec | null, extension: 'mp4' as const };
  }
  const video = await getFirstEncodableVideoCodec(['vp9', 'vp8'], size);
  const audio = withAudio ? await getFirstEncodableAudioCodec(['opus']) : null;
  if (!video || (withAudio && !audio)) throw new Error('This browser cannot create video files. Try Chrome or Edge.');
  return { format: new WebMOutputFormat(), video, audio, extension: 'webm' as const };
}

/** The clip's sound for `[from, from + samples)` of its place in the timeline, at the output rate. */
async function mixAudio(o: OpenedClip, from: number, samples: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, samples, RATE);
  if (o.audio) {
    const { clip } = o;
    const start = o.audioStart + clip.in + from * clip.speed;
    const end = Math.min(o.audioStart + clip.out, start + (samples / RATE) * clip.speed);
    const gain = ctx.createGain();
    gain.gain.value = clip.volume;
    gain.connect(ctx.destination);
    for await (const { buffer, timestamp } of o.audio.buffers(start, end)) {
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      // Changing speed this way changes pitch too, like a tape.
      node.playbackRate.value = clip.speed;
      node.connect(gain);
      const at = (timestamp - start) / clip.speed;
      node.start(Math.max(0, at), Math.max(0, start - timestamp));
    }
  }
  return ctx.startRendering();
}

export async function renderProject(
  project: Project,
  sources: (sourceKey: string) => Promise<Blob>,
  options: RenderOptions = {}
): Promise<RenderResult> {
  if (!project.clips.length) throw new Error('Add a clip first.');
  const { signal, onProgress, maxSide } = options;
  const { width, height } = outputSize(project, maxSide);
  const opened: OpenedClip[] = [];
  let output: Output | null = null;
  try {
    for (const clip of project.clips) {
      signal?.throwIfAborted();
      opened.push(await open(clip, await sources(clip.sourceKey)));
    }

    const withAudio = opened.some((o) => o.audio);
    const picked = await pickFormat(width, height, withAudio);
    const target = new BufferTarget();
    output = new Output({ format: picked.format, target });

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('This browser cannot draw video frames.');
    const video = new CanvasSource(canvas, { codec: picked.video, bitrate: QUALITY_HIGH });
    output.addVideoTrack(video, { frameRate: FPS });
    const audio = picked.audio ? new AudioBufferSource({ codec: picked.audio, bitrate: QUALITY_HIGH }) : null;
    if (audio) output.addAudioTrack(audio);
    await output.start();

    const total = totalLength(project.clips);
    const totalFrames = Math.max(1, Math.round(total * FPS));
    let elapsed = 0;
    for (const o of opened) {
      const { clip } = o;
      const speed = clip.kind === 'image' ? 1 : clip.speed;
      // Rounding against the running total keeps picture and sound together over many clips.
      const first = Math.round(elapsed * FPS);
      const last = Math.round((elapsed + clipLength(clip)) * FPS);
      const times = Array.from({ length: last - first }, (_, i) =>
        o.videoStart + clip.in + Math.max(0, (first + i) / FPS - elapsed) * speed);
      const frames: AsyncGenerator<WrappedCanvas | null> | null = o.video ? o.video.canvasesAtTimestamps(times) : null;

      const firstSample = Math.round(elapsed * RATE);
      const lastSample = Math.round((elapsed + clipLength(clip)) * RATE);
      let sample = firstSample;
      let held: CanvasImageSource | null = o.image ?? null;
      for (let f = first; f < last; f++) {
        signal?.throwIfAborted();
        if (frames) held = (await frames.next()).value?.canvas ?? held;
        const size = held as { width: number; height: number } | null;
        drawFrame(ctx, held, size?.width ?? 0, size?.height ?? 0, clip, project, width, height);
        await video.add(f / FPS, 1 / FPS);
        // Hand sound over a second at a time, so neither track runs far ahead of the other.
        if (audio && (f === last - 1 || (f - first) % FPS === FPS - 1)) {
          const until = f === last - 1 ? lastSample : Math.min(lastSample, Math.round(((f + 1) / FPS) * RATE));
          if (until > sample) {
            await audio.add(await mixAudio(o, sample / RATE - elapsed, until - sample));
            sample = until;
          }
          onProgress?.(Math.min(0.99, (f + 1) / totalFrames));
        } else if (f % 10 === 0) onProgress?.(Math.min(0.99, (f + 1) / totalFrames));
      }
      await frames?.return(undefined);
      elapsed += clipLength(clip);
    }

    await output.finalize();
    onProgress?.(1);
    return {
      blob: new Blob([target.buffer!], { type: picked.extension === 'mp4' ? 'video/mp4' : 'video/webm' }),
      extension: picked.extension,
      duration: total,
    };
  } catch (error) {
    await output?.cancel().catch(() => undefined);
    throw error;
  } finally {
    for (const o of opened) {
      o.input?.dispose();
      o.image?.close();
    }
  }
}
