import { DriveError, type DriveClient, safeName } from './driveClient';
import { extensionForMime } from './segmenter';
import type { RecordingStore } from './store';
import type { RecordingSegment, RecordingSession, RecordingSettings } from './types';

export type QueueState = 'idle' | 'waiting' | 'uploading' | 'paused_offline' | 'paused_auth' | 'paused_quota';

export interface QueueSnapshot {
  state: QueueState;
  pending: number;
  uploading: number;
  failed: number;
  uploaded: number;
  bytesPending: number;
  oldestPendingAt?: number;
  /** When the waiting batch will go if nothing else triggers it. */
  nextBatchAt?: number;
  lastError?: string;
}

export interface QueueDeps {
  store: RecordingStore;
  drive: Pick<DriveClient, 'ensureFolderPath' | 'uploadFile' | 'clearCache'>;
  settings: () => RecordingSettings;
  hasToken: () => boolean;
  isOnline?: () => boolean;
  now?: () => number;
}

export const MAX_ATTEMPTS = 8;

export function backoffMs(attempt: number): number {
  return Math.min(300_000, 5_000 * 2 ** Math.max(0, attempt - 1));
}

/** A batch goes when enough segments are waiting, when the oldest has waited long enough, or when forced. */
export function shouldRunBatch(due: RecordingSegment[], settings: Pick<RecordingSettings, 'batchSize' | 'maxWaitSeconds'>, now: number, flush = false): boolean {
  if (due.length === 0) return false;
  if (flush) return true;
  if (due.length >= settings.batchSize) return true;
  const oldest = Math.min(...due.map((s) => s.endedAt));
  return now - oldest >= settings.maxWaitSeconds * 1000;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
export function dayFolderName(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function segmentFileName(seg: RecordingSegment): string {
  const d = new Date(seg.startedAt);
  return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}_${pad(seg.index + 1, 4)}.${extensionForMime(seg.mimeType)}`;
}

export class UploadQueue {
  private running = false;
  private state: QueueState = 'idle';
  private lastError: string | undefined;
  private listeners = new Set<(s: QueueSnapshot) => void>();
  private snapshotValue: QueueSnapshot = { state: 'idle', pending: 0, uploading: 0, failed: 0, uploaded: 0, bytesPending: 0 };

  constructor(private readonly deps: QueueDeps) {}

  private now() {
    return (this.deps.now ?? Date.now)();
  }
  private online() {
    return this.deps.isOnline ? this.deps.isOnline() : typeof navigator === 'undefined' || navigator.onLine !== false;
  }

  get snapshot(): QueueSnapshot {
    return this.snapshotValue;
  }
  subscribe(fn: (s: QueueSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.snapshotValue);
    return () => this.listeners.delete(fn);
  }

  private async log(level: 'info' | 'warn' | 'error', code: string, message: string, seg?: RecordingSegment) {
    await this.deps.store.appendLog({ level, code, message, sessionId: seg?.sessionId, segmentId: seg?.id });
  }

  /** A tab closed mid-upload leaves segments marked as uploading; put them back in line. */
  async recover(): Promise<void> {
    const stuck = await this.deps.store.getSegmentsByStatus('uploading');
    for (const seg of stuck) {
      await this.deps.store.putSegment({ ...seg, status: 'pending' });
    }
    if (stuck.length) await this.log('warn', 'uploads_recovered', `${stuck.length} upload${stuck.length === 1 ? ' was' : 's were'} interrupted when the app closed and will be retried.`);
    await this.refresh();
  }

  async refresh(): Promise<QueueSnapshot> {
    const [pending, uploading, failed, uploaded] = await Promise.all(
      (['pending', 'uploading', 'failed', 'uploaded'] as const).map((s) => this.deps.store.getSegmentsByStatus(s))
    );
    const now = this.now();
    const settings = this.deps.settings();
    const oldest = pending.length ? Math.min(...pending.map((s) => s.endedAt)) : undefined;
    let state = this.state;
    if (!this.running && state === 'uploading') state = 'idle';
    if (!this.running && (state === 'idle' || state === 'waiting')) state = pending.length ? 'waiting' : 'idle';
    this.state = state;
    this.snapshotValue = {
      state,
      pending: pending.length,
      uploading: uploading.length,
      failed: failed.length,
      uploaded: uploaded.length,
      bytesPending: pending.reduce((n, s) => n + s.bytes, 0),
      oldestPendingAt: oldest,
      nextBatchAt:
        oldest !== undefined && pending.length < settings.batchSize ? oldest + settings.maxWaitSeconds * 1000 : pending.length ? now : undefined,
      lastError: this.lastError,
    };
    for (const l of this.listeners) l(this.snapshotValue);
    return this.snapshotValue;
  }

  /** Looks at what is waiting and uploads if a batch is due. Safe to call as often as you like. */
  async poke(opts: { flush?: boolean } = {}): Promise<void> {
    if (this.running) return;
    const now = this.now();
    const pending = await this.deps.store.getSegmentsByStatus('pending');
    const due = pending.filter((s) => (s.nextAttemptAt ?? 0) <= now);
    if (!this.online()) {
      this.state = 'paused_offline';
      return void (await this.refresh());
    }
    if (!this.deps.hasToken()) {
      if (due.length) this.state = 'paused_auth';
      return void (await this.refresh());
    }
    if (this.state === 'paused_offline' || this.state === 'paused_auth') this.state = 'idle';
    // Quota pauses until the person retries; do not hammer a full Drive.
    if (this.state === 'paused_quota' && !opts.flush) return void (await this.refresh());
    if (!shouldRunBatch(due, this.deps.settings(), now, opts.flush)) return void (await this.refresh());
    await this.runBatch(due);
  }

  /** Puts failed segments back in line and tries right away. */
  async retryFailed(): Promise<void> {
    for (const seg of await this.deps.store.getSegmentsByStatus('failed')) {
      await this.deps.store.putSegment({ ...seg, status: 'pending', attempts: 0, nextAttemptAt: undefined, lastError: undefined });
    }
    this.lastError = undefined;
    if (this.state === 'paused_quota') this.state = 'idle';
    await this.poke({ flush: true });
  }

  private async runBatch(due: RecordingSegment[]): Promise<void> {
    this.running = true;
    this.state = 'uploading';
    const ordered = [...due].sort((a, b) => a.startedAt - b.startedAt || a.index - b.index);
    await this.log('info', 'batch_started', `Uploading ${ordered.length} segment${ordered.length === 1 ? '' : 's'} to Google Drive.`);
    let ok = 0;
    try {
      for (const seg of ordered) {
        const outcome = await this.uploadOne(seg);
        if (outcome === 'ok') ok++;
        if (outcome === 'stop') break;
      }
    } finally {
      this.running = false;
      if (this.state === 'uploading') this.state = 'idle';
      if (ok > 0) await this.log('info', 'batch_finished', `Uploaded ${ok} of ${ordered.length}.`);
      await this.refresh();
    }
  }

  private async uploadOne(original: RecordingSegment): Promise<'ok' | 'retry' | 'stop'> {
    const { store, drive } = this.deps;
    const settings = this.deps.settings();
    const seg: RecordingSegment = { ...original, status: 'uploading' };
    await store.putSegment(seg);

    const session: RecordingSession | undefined = await store.getSession(seg.sessionId);
    const blob = await store.getBlob(seg.id);
    if (!session || !blob) {
      await store.putSegment({ ...seg, status: 'failed', lastError: 'The recorded data is no longer on this device.' });
      await this.log('error', 'segment_missing', 'A segment could not be uploaded because its data is no longer on this device.', seg);
      return 'retry';
    }

    try {
      const parent = await drive.ensureFolderPath([settings.driveFolderName, safeName(session.title), dayFolderName(seg.startedAt)]);
      const { id } = await drive.uploadFile({ name: segmentFileName(seg), mimeType: seg.mimeType, parentId: parent, blob });
      const keep = settings.keepLocalCopies;
      const done: RecordingSegment = { ...seg, status: 'uploaded', driveFileId: id, uploadedAt: this.now(), lastError: undefined, blobRemoved: !keep };
      if (!keep) await store.deleteBlob(seg.id);
      await store.putSegment(done);
      await this.log('info', 'segment_uploaded', `Segment ${seg.index + 1} of "${session.title}" is in Drive.`, done);
      this.lastError = undefined;
      return 'ok';
    } catch (err) {
      const e = err instanceof DriveError ? err : new DriveError('network', err instanceof Error ? err.message : 'Upload failed.');
      this.lastError = e.message;
      if (e.kind === 'auth') {
        await store.putSegment({ ...seg, status: 'pending' });
        this.state = 'paused_auth';
        await this.log('warn', 'drive_auth_required', e.message, seg);
        return 'stop';
      }
      if (e.kind === 'quota') {
        await store.putSegment({ ...seg, status: 'pending' });
        this.state = 'paused_quota';
        await this.log('error', 'drive_full', e.message, seg);
        return 'stop';
      }
      if (e.kind === 'not_found') drive.clearCache();
      const attempts = seg.attempts + 1;
      if (attempts >= MAX_ATTEMPTS) {
        await store.putSegment({ ...seg, status: 'failed', attempts, lastError: e.message });
        await this.log('error', 'segment_failed', `Gave up on segment ${seg.index + 1} after ${attempts} tries: ${e.message}`, seg);
        return 'retry';
      }
      const wait = backoffMs(attempts);
      await store.putSegment({ ...seg, status: 'pending', attempts, lastError: e.message, nextAttemptAt: this.now() + wait });
      await this.log('warn', 'segment_retry', `Segment ${seg.index + 1} will be tried again in ${Math.round(wait / 1000)} seconds: ${e.message}`, seg);
      // A network or server failure usually affects every upload; do not keep trying the rest right now.
      return e.kind === 'network' || e.kind === 'server' || e.kind === 'rate' ? 'stop' : 'retry';
    }
  }
}
