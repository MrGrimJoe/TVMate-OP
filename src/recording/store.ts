import { localDb } from '../db/indexedDb';
import {
  DEFAULT_RECORDING_SETTINGS,
  type RecordingLogEntry,
  type RecordingSegment,
  type RecordingSession,
  type RecordingSettings,
  type SegmentStatus,
} from './types';

/** Everything the recorder, the upload queue and the screens need from storage. */
export interface RecordingStore {
  putSession(s: RecordingSession): Promise<void>;
  getSessions(): Promise<RecordingSession[]>;
  getSession(id: string): Promise<RecordingSession | undefined>;
  /** Saves segment details, and the video data when given. */
  putSegment(seg: RecordingSegment, blob?: Blob): Promise<void>;
  getSegments(sessionId?: string): Promise<RecordingSegment[]>;
  getSegmentsByStatus(status: SegmentStatus): Promise<RecordingSegment[]>;
  getBlob(segmentId: string): Promise<Blob | undefined>;
  deleteBlob(segmentId: string): Promise<void>;
  /** Removes a session with its segments, video data and log lines. */
  deleteSession(id: string): Promise<void>;
  appendLog(entry: Omit<RecordingLogEntry, 'id' | 'at'> & { at?: number }): Promise<void>;
  getLog(opts?: { sessionId?: string; limit?: number }): Promise<RecordingLogEntry[]>;
  clearLog(): Promise<void>;
  getSettings(): Promise<RecordingSettings>;
  saveSettings(s: RecordingSettings): Promise<void>;
}

const LOG_CAP = 2000;
let logCounter = 0;
const logId = (at: number) => `${at.toString(36)}-${(logCounter++ % 1296).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

function mergeSettings(raw: Partial<RecordingSettings> | undefined): RecordingSettings {
  return { ...DEFAULT_RECORDING_SETTINGS, ...(raw ?? {}) };
}

export class IdbRecordingStore implements RecordingStore {
  async putSession(s: RecordingSession) {
    await localDb.putInto('rec_sessions', s);
  }
  async getSessions() {
    return (await localDb.getAllFrom<RecordingSession>('rec_sessions')).sort((a, b) => b.startedAt - a.startedAt);
  }
  getSession(id: string) {
    return localDb.getFrom<RecordingSession>('rec_sessions', id);
  }
  async putSegment(seg: RecordingSegment, blob?: Blob) {
    // The video goes first: a segment record must never point at data that was not stored.
    if (blob) await localDb.putInto('rec_blobs', { id: seg.id, blob });
    await localDb.putInto('rec_segments', seg);
  }
  async getSegments(sessionId?: string) {
    const rows = sessionId
      ? await localDb.getAllByIndex<RecordingSegment>('rec_segments', 'sessionId', sessionId)
      : await localDb.getAllFrom<RecordingSegment>('rec_segments');
    return rows.sort((a, b) => a.startedAt - b.startedAt || a.index - b.index);
  }
  getSegmentsByStatus(status: SegmentStatus) {
    return localDb.getAllByIndex<RecordingSegment>('rec_segments', 'status', status);
  }
  async getBlob(segmentId: string) {
    return (await localDb.getFrom<{ id: string; blob: Blob }>('rec_blobs', segmentId))?.blob;
  }
  deleteBlob(segmentId: string) {
    return localDb.deleteFrom('rec_blobs', segmentId);
  }
  async deleteSession(id: string) {
    for (const seg of await this.getSegments(id)) {
      await localDb.deleteFrom('rec_blobs', seg.id);
      await localDb.deleteFrom('rec_segments', seg.id);
    }
    for (const entry of await localDb.getAllByIndex<RecordingLogEntry>('rec_log', 'sessionId', id)) {
      await localDb.deleteFrom('rec_log', entry.id);
    }
    await localDb.deleteFrom('rec_sessions', id);
  }
  async appendLog(entry: Omit<RecordingLogEntry, 'id' | 'at'> & { at?: number }) {
    const at = entry.at ?? Date.now();
    await localDb.putInto('rec_log', { ...entry, at, id: logId(at) } satisfies RecordingLogEntry);
    // Keep the log from growing without bound: trim the oldest once it is clearly over the cap.
    const all = await localDb.getAllFrom<RecordingLogEntry>('rec_log');
    if (all.length > LOG_CAP + 200) {
      all.sort((a, b) => a.at - b.at);
      for (const old of all.slice(0, all.length - LOG_CAP)) await localDb.deleteFrom('rec_log', old.id);
    }
  }
  async getLog(opts: { sessionId?: string; limit?: number } = {}) {
    const rows = opts.sessionId
      ? await localDb.getAllByIndex<RecordingLogEntry>('rec_log', 'sessionId', opts.sessionId)
      : await localDb.getAllFrom<RecordingLogEntry>('rec_log');
    rows.sort((a, b) => b.at - a.at);
    return opts.limit ? rows.slice(0, opts.limit) : rows;
  }
  async clearLog() {
    await localDb.clearStores(['rec_log']);
  }
  async getSettings() {
    const row = await localDb.getFrom<{ id: string; value: Partial<RecordingSettings> }>('settings', 'recording_settings');
    return mergeSettings(row?.value);
  }
  async saveSettings(s: RecordingSettings) {
    await localDb.putInto('settings', { id: 'recording_settings', value: s });
  }
}

/** In-memory store with the same behaviour, for tests and for browsers where IndexedDB is unavailable. */
export class MemoryRecordingStore implements RecordingStore {
  sessions = new Map<string, RecordingSession>();
  segments = new Map<string, RecordingSegment>();
  blobs = new Map<string, Blob>();
  log: RecordingLogEntry[] = [];
  settings = mergeSettings(undefined);

  async putSession(s: RecordingSession) {
    this.sessions.set(s.id, { ...s });
  }
  async getSessions() {
    return [...this.sessions.values()].map((s) => ({ ...s })).sort((a, b) => b.startedAt - a.startedAt);
  }
  async getSession(id: string) {
    const s = this.sessions.get(id);
    return s ? { ...s } : undefined;
  }
  async putSegment(seg: RecordingSegment, blob?: Blob) {
    if (blob) this.blobs.set(seg.id, blob);
    this.segments.set(seg.id, { ...seg });
  }
  async getSegments(sessionId?: string) {
    return [...this.segments.values()]
      .filter((s) => !sessionId || s.sessionId === sessionId)
      .map((s) => ({ ...s }))
      .sort((a, b) => a.startedAt - b.startedAt || a.index - b.index);
  }
  async getSegmentsByStatus(status: SegmentStatus) {
    return (await this.getSegments()).filter((s) => s.status === status);
  }
  async getBlob(id: string) {
    return this.blobs.get(id);
  }
  async deleteBlob(id: string) {
    this.blobs.delete(id);
  }
  async deleteSession(id: string) {
    for (const seg of [...this.segments.values()].filter((s) => s.sessionId === id)) {
      this.segments.delete(seg.id);
      this.blobs.delete(seg.id);
    }
    this.log = this.log.filter((l) => l.sessionId !== id);
    this.sessions.delete(id);
  }
  async appendLog(entry: Omit<RecordingLogEntry, 'id' | 'at'> & { at?: number }) {
    const at = entry.at ?? Date.now();
    this.log.push({ ...entry, at, id: logId(at) });
  }
  async getLog(opts: { sessionId?: string; limit?: number } = {}) {
    const rows = this.log.filter((l) => !opts.sessionId || l.sessionId === opts.sessionId).sort((a, b) => b.at - a.at);
    return opts.limit ? rows.slice(0, opts.limit) : rows;
  }
  async clearLog() {
    this.log = [];
  }
  async getSettings() {
    return { ...this.settings };
  }
  async saveSettings(s: RecordingSettings) {
    this.settings = { ...s };
  }
}
