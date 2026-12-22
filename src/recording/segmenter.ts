/**
 * Cuts a live MediaStream into separately playable files.
 *
 * One MediaRecorder per segment: a recorder's output is only a valid standalone file from its own start,
 * so the stream is cut by starting the next recorder *before* stopping the current one. That overlaps the
 * two by a few milliseconds instead of leaving a gap.
 */
export interface SegmentOut {
  index: number;
  blob: Blob;
  startedAt: number;
  endedAt: number;
  mimeType: string;
}

export interface RecorderLike {
  state: string;
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null;
  onstop: (() => void) | null;
  onerror: ((e: unknown) => void) | null;
  start(timeslice?: number): void;
  stop(): void;
}

export interface SegmenterDeps {
  createRecorder?: (stream: MediaStream, opts: { mimeType?: string; videoBitsPerSecond?: number }) => RecorderLike;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  now?: () => number;
}

export interface SegmenterOptions {
  segmentMs: number;
  mimeType?: string;
  videoBitsPerSecond?: number;
}

export interface SegmenterHandlers {
  onSegment: (segment: SegmentOut) => void | Promise<void>;
  onError: (error: Error) => void;
}

const MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
];

export function pickMimeType(isSupported: (t: string) => boolean = (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)): string | null {
  return MIME_CANDIDATES.find((t) => isSupported(t)) ?? null;
}

export function extensionForMime(mime: string): string {
  return mime.includes('mp4') ? 'mp4' : 'webm';
}

export class Segmenter {
  private current: { recorder: RecorderLike; chunks: Blob[]; startedAt: number; index: number } | null = null;
  private nextIndex = 0;
  private timer: unknown = null;
  private stopped = false;
  private chain: Promise<void> = Promise.resolve();
  private readonly deps: Required<SegmenterDeps>;

  constructor(
    private readonly stream: MediaStream,
    private readonly opts: SegmenterOptions,
    private readonly handlers: SegmenterHandlers,
    deps: SegmenterDeps = {}
  ) {
    this.deps = {
      createRecorder:
        deps.createRecorder ??
        ((s, o) => new MediaRecorder(s, o) as unknown as RecorderLike),
      setTimer: deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms)),
      clearTimer: deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)),
      now: deps.now ?? (() => Date.now()),
    };
  }

  /** The recorder's real mime type, known once started. */
  get mimeType(): string {
    return this.current?.recorder.mimeType || this.opts.mimeType || 'video/webm';
  }

  start(): void {
    this.beginSegment();
    this.scheduleRotation();
  }

  private beginSegment(): void {
    const recorder = this.deps.createRecorder(this.stream, {
      mimeType: this.opts.mimeType,
      videoBitsPerSecond: this.opts.videoBitsPerSecond,
    });
    const seg = { recorder, chunks: [] as Blob[], startedAt: this.deps.now(), index: this.nextIndex++ };
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) seg.chunks.push(e.data);
    };
    recorder.onerror = (e) => this.handlers.onError(e instanceof Error ? e : new Error('The recorder stopped unexpectedly.'));
    recorder.onstop = () => {
      const endedAt = this.deps.now();
      const blob = new Blob(seg.chunks, { type: recorder.mimeType || this.opts.mimeType || 'video/webm' });
      if (blob.size === 0) return;
      // Deliver in order even if two recorders finish close together.
      this.chain = this.chain
        .then(() => this.handlers.onSegment({ index: seg.index, blob, startedAt: seg.startedAt, endedAt, mimeType: blob.type }))
        .catch((err) => this.handlers.onError(err instanceof Error ? err : new Error(String(err))));
    };
    recorder.start(2000);
    this.current = seg;
  }

  private scheduleRotation(): void {
    this.timer = this.deps.setTimer(() => {
      if (this.stopped) return;
      const previous = this.current;
      try {
        this.beginSegment();
      } catch (err) {
        this.handlers.onError(err instanceof Error ? err : new Error('Could not start the next segment.'));
        return;
      }
      if (previous && previous.recorder.state !== 'inactive') previous.recorder.stop();
      this.scheduleRotation();
    }, this.opts.segmentMs);
  }

  /** Stops recording and delivers the last, shorter segment. Resolves once everything has been handed over. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    const last = this.current;
    if (last && last.recorder.state !== 'inactive') last.recorder.stop();
    this.current = null;
    // Let the stop event fire and the chain drain.
    await new Promise((r) => setTimeout(r, 0));
    await this.chain;
  }
}
