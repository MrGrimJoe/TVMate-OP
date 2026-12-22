import { describe, expect, it, vi } from 'vitest';
import { DriveClient, DriveError, classifyDriveFailure, safeName } from '../src/recording/driveClient';
import { AuthError, DRIVE_SCOPE, buildAuthUrl, parseOAuthHash } from '../src/recording/driveAuth';
import { Segmenter, extensionForMime, pickMimeType, type RecorderLike } from '../src/recording/segmenter';
import { MemoryRecordingStore } from '../src/recording/store';
import {
  MAX_ATTEMPTS,
  UploadQueue,
  backoffMs,
  dayFolderName,
  segmentFileName,
  shouldRunBatch,
} from '../src/recording/queue';
import { DEFAULT_RECORDING_SETTINGS, type RecordingSegment, type RecordingSession } from '../src/recording/types';

// ---------------------------------------------------------------- segmenter

class FakeRecorder implements RecorderLike {
  state = 'inactive';
  mimeType = 'video/webm';
  ondataavailable: RecorderLike['ondataavailable'] = null;
  onstop: RecorderLike['onstop'] = null;
  onerror: RecorderLike['onerror'] = null;
  constructor(readonly id: number, private readonly payload: string) {}
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob([this.payload]) });
    this.onstop?.();
  }
}

function makeSegmenter(segmentMs = 1000) {
  const recorders: FakeRecorder[] = [];
  let clock = 1_000_000;
  const timers: Array<{ fn: () => void; at: number; id: number }> = [];
  let timerId = 0;
  const out: Array<{ index: number; size: number; startedAt: number; endedAt: number }> = [];
  const errors: Error[] = [];
  const seg = new Segmenter(
    {} as MediaStream,
    { segmentMs },
    { onSegment: (s) => void out.push({ index: s.index, size: s.blob.size, startedAt: s.startedAt, endedAt: s.endedAt }), onError: (e) => errors.push(e) },
    {
      createRecorder: () => {
        const r = new FakeRecorder(recorders.length, `seg-${recorders.length}`);
        recorders.push(r);
        return r;
      },
      setTimer: (fn, ms) => {
        const t = { fn, at: clock + ms, id: ++timerId };
        timers.push(t);
        return t.id;
      },
      clearTimer: (h) => {
        const i = timers.findIndex((t) => t.id === h);
        if (i >= 0) timers.splice(i, 1);
      },
      now: () => clock,
    }
  );
  const advance = (ms: number) => {
    clock += ms;
    for (const t of [...timers].filter((x) => x.at <= clock)) {
      timers.splice(timers.indexOf(t), 1);
      t.fn();
    }
  };
  return { seg, recorders, out, errors, advance };
}

describe('Segmenter', () => {
  it('starts the next recorder before stopping the current one, so nothing is lost between segments', () => {
    const { seg, recorders, advance } = makeSegmenter();
    seg.start();
    expect(recorders).toHaveLength(1);
    advance(1000);
    expect(recorders).toHaveLength(2);
    expect(recorders[1].state).toBe('recording');
    expect(recorders[0].state).toBe('inactive');
  });

  it('delivers numbered segments in order and a short final one on stop', async () => {
    const { seg, out, advance } = makeSegmenter();
    seg.start();
    advance(1000);
    advance(1000);
    await seg.stop();
    expect(out.map((s) => s.index)).toEqual([0, 1, 2]);
    expect(out.every((s) => s.size > 0)).toBe(true);
    expect(out[0].endedAt).toBeGreaterThanOrEqual(out[0].startedAt);
  });

  it('does not rotate after stop', async () => {
    const { seg, recorders, advance } = makeSegmenter();
    seg.start();
    await seg.stop();
    advance(5000);
    expect(recorders).toHaveLength(1);
  });

  it('reports a failure to start the next segment', () => {
    const { seg, errors, advance, recorders } = makeSegmenter();
    seg.start();
    const original = recorders[0];
    expect(original).toBeDefined();
    // Make creating the next recorder throw.
    (seg as unknown as { deps: { createRecorder: () => never } }).deps.createRecorder = () => {
      throw new Error('boom');
    };
    advance(1000);
    expect(errors[0]?.message).toBe('boom');
  });
});

describe('mime selection', () => {
  it('prefers VP9 webm and falls back in order', () => {
    expect(pickMimeType(() => true)).toBe('video/webm;codecs=vp9,opus');
    expect(pickMimeType((t) => t === 'video/mp4')).toBe('video/mp4');
    expect(pickMimeType(() => false)).toBeNull();
    expect(extensionForMime('video/mp4;codecs=avc1')).toBe('mp4');
    expect(extensionForMime('video/webm')).toBe('webm');
  });
});

// ---------------------------------------------------------------- auth

describe('Drive sign-in', () => {
  const state = 'st-123';
  it('builds a request for the narrow drive.file scope only', () => {
    const u = new URL(buildAuthUrl('abc.apps.googleusercontent.com', 'https://tv.example/oauth/google.html', state));
    expect(u.searchParams.get('scope')).toBe(DRIVE_SCOPE);
    expect(u.searchParams.get('response_type')).toBe('token');
    expect(u.searchParams.get('state')).toBe(state);
    expect(u.searchParams.get('redirect_uri')).toBe('https://tv.example/oauth/google.html');
  });

  it('accepts a good response and computes expiry', () => {
    const t = parseOAuthHash(`access_token=ya29.x&expires_in=3599&scope=${encodeURIComponent(DRIVE_SCOPE)}&state=${state}&token_type=Bearer`, state, 1000);
    expect(t.accessToken).toBe('ya29.x');
    expect(t.expiresAt).toBe(1000 + 3599_000);
  });

  it('rejects a mismatched state, a denial, and a missing Drive permission', () => {
    expect(() => parseOAuthHash(`access_token=x&expires_in=10&scope=${DRIVE_SCOPE}&state=other`, state)).toThrow(AuthError);
    expect(() => parseOAuthHash('error=access_denied', state)).toThrow(/not granted/);
    expect(() => parseOAuthHash(`access_token=x&expires_in=10&scope=email&state=${state}`, state)).toThrow(/Drive file access/);
    expect(() => parseOAuthHash(`expires_in=10&scope=${DRIVE_SCOPE}&state=${state}`, state)).toThrow(AuthError);
  });
});

// ---------------------------------------------------------------- drive client

function driveFetch(routes: Array<(url: string, init?: RequestInit) => Response | undefined>) {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; bodySize?: number }> = [];
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    calls.push({ url, method: init?.method ?? 'GET', headers, bodySize: init?.body instanceof Blob ? init.body.size : undefined });
    for (const r of routes) {
      const res = r(url, init);
      if (res) return res;
    }
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('DriveClient', () => {
  it('finds existing folders and creates missing ones, caching the result', async () => {
    const { impl, calls } = driveFetch([
      (u, i) => (u.includes('/drive/v3/files?q=') && u.includes('TVmate') ? new Response(JSON.stringify({ files: [{ id: 'root-app' }] })) : undefined),
      (u) => (u.includes('/drive/v3/files?q=') ? new Response(JSON.stringify({ files: [] })) : undefined),
      (u, i) => (u.includes('/drive/v3/files?fields=id') && i?.method === 'POST' ? new Response(JSON.stringify({ id: `new-${JSON.parse(String(i.body)).name}` })) : undefined),
    ]);
    const c = new DriveClient(() => 'tok', impl);
    const id = await c.ensureFolderPath(['TVmate Recordings', "Front door's cam", '2026-12-20']);
    expect(id).toBe('new-2026-12-20');
    expect(calls.every((x) => x.headers.authorization === 'Bearer tok')).toBe(true);
    const before = calls.length;
    await c.ensureFolderPath(['TVmate Recordings', "Front door's cam", '2026-12-20']);
    expect(calls.length).toBe(before); // all cached
    // The apostrophe was escaped inside the query.
    expect(calls.some((x) => decodeURIComponent(x.url).includes("name='Front door\\'s cam'"))).toBe(true);
  });

  it('uploads in one request when the file fits a chunk', async () => {
    const { impl, calls } = driveFetch([
      (u, i) => (u.includes('uploadType=resumable') ? new Response('', { status: 200, headers: { Location: 'https://upload.example/session1' } }) : undefined),
      (u, i) => (u === 'https://upload.example/session1' ? new Response(JSON.stringify({ id: 'file-1' }), { status: 200 }) : undefined),
    ]);
    const c = new DriveClient(() => 'tok', impl);
    const r = await c.uploadFile({ name: 'a.webm', mimeType: 'video/webm', parentId: 'p', blob: new Blob([new Uint8Array(1000)]) });
    expect(r.id).toBe('file-1');
    const put = calls.find((x) => x.method === 'PUT')!;
    expect(put.headers['content-range']).toBe('bytes 0-999/1000');
    expect(calls[0].headers['x-upload-content-length']).toBe('1000');
  });

  it('uploads large files in 256 KiB-aligned chunks and follows Drive\u2019s resume ranges', async () => {
    const chunk = 256 * 1024;
    const size = chunk * 2 + 100;
    let received = 0;
    const { impl, calls } = driveFetch([
      (u) => (u.includes('uploadType=resumable') ? new Response('', { headers: { Location: 'https://upload.example/s2' } }) : undefined),
      (u, i) => {
        if (u !== 'https://upload.example/s2') return undefined;
        received += (i?.body as Blob).size;
        return received < size ? new Response('', { status: 308, headers: { Range: `bytes=0-${received - 1}` } }) : new Response(JSON.stringify({ id: 'big' }));
      },
    ]);
    const c = new DriveClient(() => 'tok', impl);
    const r = await c.uploadFile({ name: 'b.webm', mimeType: 'video/webm', parentId: 'p', blob: new Blob([new Uint8Array(size)]), chunkBytes: chunk });
    expect(r.id).toBe('big');
    const ranges = calls.filter((x) => x.method === 'PUT').map((x) => x.headers['content-range']);
    expect(ranges).toEqual([`bytes 0-${chunk - 1}/${size}`, `bytes ${chunk}-${chunk * 2 - 1}/${size}`, `bytes ${chunk * 2}-${size - 1}/${size}`]);
  });

  it('classifies failures so the queue can react correctly', () => {
    expect(classifyDriveFailure(401, '').kind).toBe('auth');
    expect(classifyDriveFailure(403, JSON.stringify({ error: { errors: [{ reason: 'storageQuotaExceeded' }] } })).kind).toBe('quota');
    expect(classifyDriveFailure(403, JSON.stringify({ error: { errors: [{ reason: 'userRateLimitExceeded' }] } })).kind).toBe('rate');
    expect(classifyDriveFailure(403, '{}').kind).toBe('auth');
    expect(classifyDriveFailure(429, '').kind).toBe('rate');
    expect(classifyDriveFailure(503, '').kind).toBe('server');
    expect(classifyDriveFailure(404, '').kind).toBe('not_found');
  });

  it('turns a dropped connection into a network error and refuses to run without a token', async () => {
    const c = new DriveClient(() => 'tok', (async () => { throw new TypeError('x'); }) as unknown as typeof fetch);
    await expect(c.ensureFolderPath(['a'])).rejects.toMatchObject({ kind: 'network' });
    const none = new DriveClient(() => null, (async () => new Response('{}')) as unknown as typeof fetch);
    await expect(none.ensureFolderPath(['a'])).rejects.toMatchObject({ kind: 'auth' });
  });

  it('makes names safe for Drive', () => {
    expect(safeName('Cam: front/back?')).toBe('Cam front back');
    expect(safeName('   ')).toBe('Untitled');
    expect(safeName('x'.repeat(200)).length).toBe(80);
  });
});

// ---------------------------------------------------------------- queue

const T0 = Date.UTC(2026, 11, 20, 9, 5, 7);
function seed(store: MemoryRecordingStore, n: number, opts: { endedAtOffset?: number } = {}) {
  const session: RecordingSession = {
    id: 's1', title: 'Front door', sourceKind: 'camera', sourceLabel: 'Front door', startedAt: T0, status: 'recording',
    segmentSeconds: 60, mimeType: 'video/webm', segmentCount: n, bytesTotal: n * 100, toDrive: true,
  };
  store.sessions.set(session.id, session);
  const segs: RecordingSegment[] = [];
  for (let i = 0; i < n; i++) {
    const seg: RecordingSegment = {
      id: `s1-${i}`, sessionId: 's1', index: i, startedAt: T0 + i * 60_000, endedAt: T0 + (i + 1) * 60_000 + (opts.endedAtOffset ?? 0),
      bytes: 100, mimeType: 'video/webm', status: 'pending', attempts: 0,
    };
    store.segments.set(seg.id, seg);
    store.blobs.set(seg.id, new Blob([new Uint8Array(100)]));
    segs.push(seg);
  }
  return segs;
}

function fakeDrive(behaviour: (name: string) => 'ok' | DriveError) {
  const uploaded: string[] = [];
  return {
    uploaded,
    drive: {
      clearCache: vi.fn(),
      ensureFolderPath: vi.fn(async (path: string[]) => path.join('>')),
      uploadFile: vi.fn(async (a: { name: string; parentId: string }) => {
        const r = behaviour(a.name);
        if (r !== 'ok') throw r;
        uploaded.push(`${a.parentId}/${a.name}`);
        return { id: `drive-${a.name}` };
      }),
    },
  };
}

function makeQueue(store: MemoryRecordingStore, drive: ReturnType<typeof fakeDrive>['drive'], over: { now?: number; online?: boolean; token?: boolean; settings?: Partial<typeof DEFAULT_RECORDING_SETTINGS> } = {}) {
  const clock = { t: over.now ?? T0 + 10 * 60_000 };
  const flags = { online: over.online ?? true, token: over.token ?? true };
  const settings = { ...DEFAULT_RECORDING_SETTINGS, batchSize: 3, maxWaitSeconds: 300, ...over.settings };
  const q = new UploadQueue({ store, drive, settings: () => settings, hasToken: () => flags.token, isOnline: () => flags.online, now: () => clock.t });
  return { q, clock, flags, settings };
}

describe('batching rules', () => {
  const s = (endedAt: number): RecordingSegment => ({ id: 'x', sessionId: 's', index: 0, startedAt: 0, endedAt, bytes: 1, mimeType: 'video/webm', status: 'pending', attempts: 0 });
  it('waits for a full batch or for the oldest segment to age', () => {
    const cfg = { batchSize: 3, maxWaitSeconds: 300 };
    expect(shouldRunBatch([], cfg, 1_000_000)).toBe(false);
    expect(shouldRunBatch([s(999_000), s(999_000)], cfg, 1_000_000)).toBe(false);
    expect(shouldRunBatch([s(999_000), s(999_000), s(999_000)], cfg, 1_000_000)).toBe(true);
    expect(shouldRunBatch([s(600_000)], cfg, 1_000_000)).toBe(true); // waited 400 s
    expect(shouldRunBatch([s(999_000)], cfg, 1_000_000, true)).toBe(true); // flushed
  });
  it('backs off exponentially up to five minutes', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(backoffMs)).toEqual([5000, 10000, 20000, 40000, 80000, 160000, 300000, 300000]);
  });
  it('names files and day folders predictably', () => {
    const seg = { ...s(0), startedAt: new Date(2026, 11, 20, 9, 5, 7).getTime(), index: 11 };
    expect(segmentFileName(seg)).toBe('090507_0012.webm');
    expect(dayFolderName(new Date(2026, 0, 3).getTime())).toBe('2026-01-03');
  });
});

describe('UploadQueue', () => {
  it('holds a small batch back, then sends it all once the batch size is reached', async () => {
    const store = new MemoryRecordingStore();
    seed(store, 2);
    const { drive, uploaded } = fakeDrive(() => 'ok');
    const { q, clock } = makeQueue(store, drive, { now: T0 + 3 * 60_000 });
    await q.poke();
    expect(uploaded).toHaveLength(0);
    expect(q.snapshot.state).toBe('waiting');
    expect(q.snapshot.pending).toBe(2);
    store.segments.set('s1-2', { id: 's1-2', sessionId: 's1', index: 2, startedAt: T0 + 120_000, endedAt: T0 + 180_000, bytes: 100, mimeType: 'video/webm', status: 'pending', attempts: 0 });
    store.blobs.set('s1-2', new Blob(['x']));
    clock.t = T0 + 181_000;
    await q.poke();
    expect(uploaded).toHaveLength(3);
    expect(uploaded[0]).toBe('TVmate Recordings>Front door>2026-12-20/090507_0001.webm'.replace('090507', new Date(T0).toTimeString().slice(0, 8).replace(/:/g, '')));
    expect(q.snapshot.uploaded).toBe(3);
  });

  it('sends a lone segment once it has waited the maximum time', async () => {
    const store = new MemoryRecordingStore();
    seed(store, 1);
    const { drive, uploaded } = fakeDrive(() => 'ok');
    const { q, clock } = makeQueue(store, drive, { now: T0 + 2 * 60_000 });
    await q.poke();
    expect(uploaded).toHaveLength(0);
    clock.t = T0 + 60_000 + 301_000;
    await q.poke();
    expect(uploaded).toHaveLength(1);
  });

  it('removes the local copy after upload unless told to keep it, and records both in the log', async () => {
    const store = new MemoryRecordingStore();
    seed(store, 3);
    const { drive } = fakeDrive(() => 'ok');
    await makeQueue(store, drive).q.poke();
    expect(store.blobs.size).toBe(0);
    expect((await store.getSegments())[0]).toMatchObject({ status: 'uploaded', blobRemoved: true });
    expect(store.log.map((l) => l.code)).toEqual(expect.arrayContaining(['batch_started', 'segment_uploaded', 'batch_finished']));

    const keep = new MemoryRecordingStore();
    seed(keep, 3);
    await makeQueue(keep, fakeDrive(() => 'ok').drive, { settings: { keepLocalCopies: true } }).q.poke();
    expect(keep.blobs.size).toBe(3);
  });

  it('pauses for sign-in on an expired token without losing or failing anything', async () => {
    const store = new MemoryRecordingStore();
    seed(store, 3);
    const { drive } = fakeDrive(() => new DriveError('auth', 'expired'));
    const { q } = makeQueue(store, drive);
    await q.poke();
    expect(q.snapshot.state).toBe('paused_auth');
    const segs = await store.getSegments();
    expect(segs.every((s) => s.status === 'pending' && s.attempts === 0)).toBe(true);
    expect(drive.uploadFile).toHaveBeenCalledTimes(1);
    expect(store.log.some((l) => l.code === 'drive_auth_required')).toBe(true);
  });

  it('pauses without a token and when offline, then carries on', async () => {
    const store = new MemoryRecordingStore();
    seed(store, 3);
    const { drive, uploaded } = fakeDrive(() => 'ok');
    const { q, flags } = makeQueue(store, drive, { token: false });
    await q.poke();
    expect(q.snapshot.state).toBe('paused_auth');
    flags.token = true;
    flags.online = false;
    await q.poke();
    expect(q.snapshot.state).toBe('paused_offline');
    flags.online = true;
    await q.poke();
    expect(uploaded).toHaveLength(3);
  });

  it('retries a flaky segment with growing waits and stops the batch on network trouble', async () => {
    const store = new MemoryRecordingStore();
    seed(store, 3);
    const { drive } = fakeDrive(() => new DriveError('network', 'offline-ish'));
    const { q, clock } = makeQueue(store, drive);
    await q.poke();
    let first = (await store.getSegments())[0];
    expect(first).toMatchObject({ status: 'pending', attempts: 1 });
    expect(first.nextAttemptAt).toBe(clock.t + 5000);
    expect(drive.uploadFile).toHaveBeenCalledTimes(1);

    await q.poke(); // too early: nothing is due except the other two segments
    clock.t += 6000;
    await q.poke();
    first = (await store.getSegments())[0];
    expect(first.attempts).toBe(2);
    expect(first.nextAttemptAt).toBe(clock.t + 10_000);
  });

  it('gives up after the maximum attempts and lets a person retry', async () => {
    const store = new MemoryRecordingStore();
    const [seg] = seed(store, 1);
    store.segments.set(seg.id, { ...seg, attempts: MAX_ATTEMPTS - 1 });
    const { drive, uploaded } = fakeDrive(() => new DriveError('bad_request', 'nope'));
    const { q } = makeQueue(store, drive, { settings: { batchSize: 1 } });
    await q.poke();
    expect((await store.getSegments())[0].status).toBe('failed');
    expect(q.snapshot.failed).toBe(1);

    drive.uploadFile.mockImplementation(async (a: { name: string }) => ({ id: `ok-${a.name}` }));
    await q.retryFailed();
    expect((await store.getSegments())[0]).toMatchObject({ status: 'uploaded', attempts: 0 });
  });

  it('stops and waits when Drive is full', async () => {
    const store = new MemoryRecordingStore();
    seed(store, 3);
    const { drive } = fakeDrive(() => new DriveError('quota', 'full'));
    const { q } = makeQueue(store, drive);
    await q.poke();
    expect(q.snapshot.state).toBe('paused_quota');
    await q.poke();
    expect(drive.uploadFile).toHaveBeenCalledTimes(1); // does not hammer a full Drive
  });

  it('fails a segment whose data is gone rather than retrying forever', async () => {
    const store = new MemoryRecordingStore();
    seed(store, 3);
    store.blobs.delete('s1-0');
    const { drive } = fakeDrive(() => 'ok');
    await makeQueue(store, drive).q.poke();
    const first = (await store.getSegments()).find((s) => s.id === 's1-0')!;
    expect(first.status).toBe('failed');
    expect(first.lastError).toMatch(/no longer on this device/);
  });

  it('puts uploads that were interrupted by closing the app back in line', async () => {
    const store = new MemoryRecordingStore();
    const [seg] = seed(store, 1);
    store.segments.set(seg.id, { ...seg, status: 'uploading' });
    const { drive } = fakeDrive(() => 'ok');
    const { q } = makeQueue(store, drive);
    await q.recover();
    expect((await store.getSegments())[0].status).toBe('pending');
    expect(store.log.some((l) => l.code === 'uploads_recovered')).toBe(true);
  });
});
