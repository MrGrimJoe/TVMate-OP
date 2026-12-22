import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { localDb } from '../src/db/indexedDb';
import { logToCsv, logToJson } from '../src/recording/logExport';
import { IdbRecordingStore } from '../src/recording/store';
import { DEFAULT_RECORDING_SETTINGS, type RecordingSegment, type RecordingSession } from '../src/recording/types';

const session = (id: string, startedAt = 1000): RecordingSession => ({
  id, title: `Cam ${id}`, sourceKind: 'camera', sourceLabel: 'Cam', startedAt, status: 'stopped',
  segmentSeconds: 60, mimeType: 'video/webm', segmentCount: 0, bytesTotal: 0, toDrive: true,
});
const segment = (sessionId: string, index: number, status: RecordingSegment['status'] = 'pending'): RecordingSegment => ({
  id: `${sessionId}_${index}`, sessionId, index, startedAt: 1000 + index, endedAt: 2000 + index, bytes: 10, mimeType: 'video/webm', status, attempts: 0,
});

beforeEach(async () => {
  await localDb.clearAllData();
});

describe('IdbRecordingStore (real IndexedDB behaviour)', () => {
  it('creates the recording stores in the upgraded schema and round-trips sessions newest first', async () => {
    const store = new IdbRecordingStore();
    await store.putSession(session('a', 1000));
    await store.putSession(session('b', 5000));
    expect((await store.getSessions()).map((s) => s.id)).toEqual(['b', 'a']);
    expect((await store.getSession('a'))?.title).toBe('Cam a');
    expect(await store.getSession('missing')).toBeUndefined();
  });

  it('keeps video data apart from segment details and queries by status and session', async () => {
    const store = new IdbRecordingStore();
    await store.putSession(session('a'));
    await store.putSegment(segment('a', 0, 'pending'), new Blob(['zero']));
    await store.putSegment(segment('a', 1, 'uploaded'));
    await store.putSegment(segment('a', 2, 'pending'), new Blob(['two']));
    expect((await store.getSegmentsByStatus('pending')).map((s) => s.index)).toEqual([0, 2]);
    expect((await store.getSegments('a')).map((s) => s.index)).toEqual([0, 1, 2]);
    expect(await (await store.getBlob('a_0'))!.text()).toBe('zero');
    await store.deleteBlob('a_0');
    expect(await store.getBlob('a_0')).toBeUndefined();
    expect((await store.getSegments('a')).length).toBe(3); // details stay after the data is removed
  });

  it('deleting a session removes its segments, data and log lines but not another session\u2019s', async () => {
    const store = new IdbRecordingStore();
    for (const id of ['a', 'b']) {
      await store.putSession(session(id));
      await store.putSegment(segment(id, 0), new Blob([id]));
      await store.appendLog({ level: 'info', code: 'x', message: id, sessionId: id });
    }
    await store.deleteSession('a');
    expect(await store.getSession('a')).toBeUndefined();
    expect(await store.getSegments('a')).toEqual([]);
    expect(await store.getBlob('a_0')).toBeUndefined();
    expect((await store.getLog({ sessionId: 'a' })).length).toBe(0);
    expect((await store.getSegments('b')).length).toBe(1);
    expect(await store.getBlob('b_0')).toBeDefined();
    expect((await store.getLog({ sessionId: 'b' })).length).toBe(1);
  });

  it('logs newest first, filters by session, limits, and clears', async () => {
    const store = new IdbRecordingStore();
    await store.appendLog({ level: 'info', code: 'one', message: '1', at: 100 });
    await store.appendLog({ level: 'warn', code: 'two', message: '2', at: 200, sessionId: 's' });
    await store.appendLog({ level: 'error', code: 'three', message: '3', at: 300 });
    expect((await store.getLog()).map((l) => l.code)).toEqual(['three', 'two', 'one']);
    expect((await store.getLog({ limit: 2 })).length).toBe(2);
    expect((await store.getLog({ sessionId: 's' })).map((l) => l.code)).toEqual(['two']);
    await store.clearLog();
    expect(await store.getLog()).toEqual([]);
  });

  it('keeps settings with defaults for anything not saved, and survives a full app reset only as cleared', async () => {
    const store = new IdbRecordingStore();
    expect(await store.getSettings()).toEqual(DEFAULT_RECORDING_SETTINGS);
    await store.saveSettings({ ...DEFAULT_RECORDING_SETTINGS, batchSize: 9, driveClientId: 'abc' });
    expect((await store.getSettings()).batchSize).toBe(9);
    await store.putSession(session('a'));
    await localDb.clearAllData(); // "Reset all app data" must also remove recordings
    expect(await store.getSessions()).toEqual([]);
    expect((await store.getSettings()).batchSize).toBe(DEFAULT_RECORDING_SETTINGS.batchSize);
  });
});

describe('log export', () => {
  const entries = [
    { id: '2', at: Date.UTC(2026, 11, 20, 9, 1), level: 'error' as const, code: 'segment_failed', message: 'Gave up: "quota", full', sessionId: 's', segmentId: 's_1' },
    { id: '1', at: Date.UTC(2026, 11, 20, 9, 0), level: 'info' as const, code: 'segment_uploaded', message: 'ok' },
  ];
  it('writes CSV oldest first with quoting', () => {
    const csv = logToCsv(entries).split('\r\n');
    expect(csv[0]).toBe('time,level,event,session,segment,message');
    expect(csv[1]).toContain('segment_uploaded');
    expect(csv[2]).toContain('"Gave up: ""quota"", full"');
  });
  it('writes JSON with ISO times', () => {
    const json = JSON.parse(logToJson(entries));
    expect(json[0].time).toBe('2026-12-20T09:00:00.000Z');
    expect(json).toHaveLength(2);
  });
});
