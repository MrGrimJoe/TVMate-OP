import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { saveFile } from '../gallery/saveFile';
import { redactUrl } from '../security/cryptoVault';
import { CaptureError, isRecordingSupported, type Capture } from './capture';
import { DriveAuth } from './driveAuth';
import { DriveClient } from './driveClient';
import { UploadQueue, segmentFileName, type QueueSnapshot } from './queue';
import { Segmenter, pickMimeType } from './segmenter';
import { IdbRecordingStore, MemoryRecordingStore, type RecordingStore } from './store';
import {
  DEFAULT_RECORDING_SETTINGS,
  type RecordingLogEntry,
  type RecordingSegment,
  type RecordingSession,
  type RecordingSettings,
} from './types';

export interface StartRecordingArgs {
  title: string;
  sourceKind: RecordingSession['sourceKind'];
  sourceId?: string;
  /** Shown in lists. A camera name, or an address (it is redacted here before it is stored). */
  sourceLabel: string;
  toDrive: boolean;
  /** Called once to obtain the media; throws CaptureError when the source cannot be recorded. */
  capture: () => Capture | Promise<Capture>;
}

interface DriveStatus {
  connected: boolean;
  expiresAt: number | null;
  email?: string;
  busy: boolean;
  error?: string;
}

interface RecordingContextValue {
  supported: boolean;
  ready: boolean;
  settings: RecordingSettings;
  updateSettings: (patch: Partial<RecordingSettings>) => Promise<void>;
  sessions: RecordingSession[];
  segments: RecordingSegment[];
  log: RecordingLogEntry[];
  queue: QueueSnapshot;
  drive: DriveStatus;
  activeIds: ReadonlySet<string>;
  /** Segments waiting on this device, in bytes. */
  localBytes: number;
  connectDrive: () => Promise<void>;
  disconnectDrive: () => Promise<void>;
  startRecording: (args: StartRecordingArgs) => Promise<{ ok: true; sessionId: string } | { ok: false; message: string; needsDrive?: boolean }>;
  stopRecording: (sessionId: string) => Promise<void>;
  uploadNow: () => Promise<void>;
  retryFailed: () => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
  downloadSegment: (segmentId: string) => Promise<void>;
  /** The video data of a segment, if it is still on this device. */
  getSegmentBlob: (segmentId: string) => Promise<Blob | undefined>;
  clearLog: () => Promise<void>;
}

const EMPTY_QUEUE: QueueSnapshot = { state: 'idle', pending: 0, uploading: 0, failed: 0, uploaded: 0, bytesPending: 0 };
const Ctx = createContext<RecordingContextValue | null>(null);

interface Active {
  segmenter: Segmenter;
  capture: Capture;
  wakeLock?: { release: () => Promise<void> } | null;
}

export const RecordingProvider: React.FC<{ children: React.ReactNode; store?: RecordingStore }> = ({ children, store: injected }) => {
  const store = useMemo<RecordingStore>(() => injected ?? (typeof indexedDB !== 'undefined' ? new IdbRecordingStore() : new MemoryRecordingStore()), [injected]);
  const auth = useRef(new DriveAuth()).current;
  const driveClient = useRef(new DriveClient(() => auth.getToken())).current;

  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<RecordingSettings>(DEFAULT_RECORDING_SETTINGS);
  const settingsRef = useRef(settings);
  const [sessions, setSessions] = useState<RecordingSession[]>([]);
  const [segments, setSegments] = useState<RecordingSegment[]>([]);
  const [log, setLog] = useState<RecordingLogEntry[]>([]);
  const [queue, setQueue] = useState<QueueSnapshot>(EMPTY_QUEUE);
  const [drive, setDrive] = useState<DriveStatus>({ connected: false, expiresAt: null, busy: false });
  const [activeIds, setActiveIds] = useState<ReadonlySet<string>>(new Set());
  const active = useRef(new Map<string, Active>());

  const queueRef = useRef<UploadQueue | null>(null);
  if (!queueRef.current) {
    queueRef.current = new UploadQueue({
      store,
      drive: driveClient,
      settings: () => settingsRef.current,
      hasToken: () => auth.getToken() !== null,
    });
  }
  const uploadQueue = queueRef.current;

  const refresh = useCallback(async () => {
    const [s, g, l] = await Promise.all([store.getSessions(), store.getSegments(), store.getLog({ limit: 500 })]);
    setSessions(s);
    setSegments(g);
    setLog(l);
    await uploadQueue.refresh();
  }, [store, uploadQueue]);

  // ---- startup
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const saved = await store.getSettings();
        if (!alive) return;
        settingsRef.current = saved;
        setSettings(saved);
        // A recording that was running when the tab closed cannot continue; close it honestly.
        for (const s of await store.getSessions()) {
          if (s.status === 'recording') {
            await store.putSession({ ...s, status: 'stopped', endedAt: s.endedAt ?? Date.now(), lastError: 'The app was closed while recording.' });
            await store.appendLog({ level: 'warn', code: 'recording_interrupted', message: `"${s.title}" stopped because the app was closed.`, sessionId: s.id });
          }
        }
        await uploadQueue.recover();
        await refresh();
      } catch {
        // Storage unavailable: the screens simply show nothing saved.
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [store, uploadQueue, refresh]);

  useEffect(() => uploadQueue.subscribe(setQueue), [uploadQueue]);

  // ---- Drive connection state
  useEffect(
    () =>
      auth.subscribe((t) => {
        setDrive((d) => ({ ...d, connected: t !== null, expiresAt: t?.expiresAt ?? null, error: undefined, email: t ? d.email : undefined }));
        if (t) void uploadQueue.poke({ flush: true }).then(refresh);
      }),
    [auth, uploadQueue, refresh]
  );
  // The token lapses by itself after about an hour; reflect that in the UI.
  useEffect(() => {
    const id = window.setInterval(() => {
      setDrive((d) => (d.connected && auth.getToken() === null ? { ...d, connected: false } : d));
    }, 15_000);
    return () => window.clearInterval(id);
  }, [auth]);

  // ---- upload heartbeat
  useEffect(() => {
    const tick = () => void uploadQueue.poke().then(refresh);
    const id = window.setInterval(tick, 5000);
    window.addEventListener('online', tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('online', tick);
    };
  }, [uploadQueue, refresh]);

  // ---- leaving the page while recording loses the open segment
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (active.current.size > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<RecordingSettings>) => {
      const next = { ...settingsRef.current, ...patch };
      settingsRef.current = next;
      setSettings(next);
      await store.saveSettings(next);
    },
    [store]
  );

  const connectDrive = useCallback(async () => {
    setDrive((d) => ({ ...d, busy: true, error: undefined }));
    try {
      await auth.connect(settingsRef.current.driveClientId);
      let email: string | undefined;
      try {
        email = (await driveClient.about()).email;
      } catch {
        // The account name is a nicety; uploading does not need it.
      }
      setDrive((d) => ({ ...d, busy: false, email }));
      await store.appendLog({ level: 'info', code: 'drive_connected', message: email ? `Connected to Google Drive as ${email}.` : 'Connected to Google Drive.' });
      await refresh();
    } catch (err) {
      setDrive((d) => ({ ...d, busy: false, error: err instanceof Error ? err.message : 'Could not connect to Google Drive.' }));
    }
  }, [auth, driveClient, store, refresh]);

  const disconnectDrive = useCallback(async () => {
    await auth.disconnect();
    driveClient.clearCache();
    await store.appendLog({ level: 'info', code: 'drive_disconnected', message: 'Disconnected from Google Drive.' });
    await refresh();
  }, [auth, driveClient, store, refresh]);

  const localBytes = useMemo(
    () => segments.filter((s) => (s.status === 'pending' || s.status === 'uploading' || s.status === 'failed' || s.status === 'local') && !s.blobRemoved).reduce((n, s) => n + s.bytes, 0),
    [segments]
  );

  const stopRecording = useCallback(
    async (sessionId: string, reason?: string) => {
      const a = active.current.get(sessionId);
      if (a) {
        active.current.delete(sessionId);
        await a.segmenter.stop();
        a.capture.stop();
        try {
          await a.wakeLock?.release();
        } catch {
          // Already released.
        }
        setActiveIds(new Set(active.current.keys()));
      }
      // Read the session only now: stopping delivers the final segment, which updates its counts.
      const session = await store.getSession(sessionId);
      if (session && session.status === 'recording') {
        await store.putSession({ ...session, status: reason ? 'failed' : 'stopped', endedAt: Date.now(), lastError: reason });
        await store.appendLog({
          level: reason ? 'warn' : 'info',
          code: reason ? 'recording_stopped_early' : 'recording_stopped',
          message: reason ? `"${session.title}" stopped: ${reason}` : `Stopped recording "${session.title}".`,
          sessionId,
        });
        if (session.toDrive) await uploadQueue.poke({ flush: true });
      }
      await refresh();
    },
    [store, uploadQueue, refresh]
  );

  const startRecording = useCallback<RecordingContextValue['startRecording']>(
    async (args) => {
      if (!isRecordingSupported()) return { ok: false, message: 'This browser cannot record video.' };
      const cfg = settingsRef.current;
      if (args.toDrive && auth.getToken() === null) return { ok: false, needsDrive: true, message: 'Connect Google Drive first, or record to this device only.' };
      const pending = (await store.getSegments()).filter((s) => !s.blobRemoved && s.status !== 'uploaded').reduce((n, s) => n + s.bytes, 0);
      if (pending > cfg.localLimitMb * 1024 * 1024) {
        return { ok: false, message: `Recordings waiting on this device already use more than ${cfg.localLimitMb} MB. Upload or delete some first, or raise the limit in Backup settings.` };
      }
      const mimeType = pickMimeType();
      if (!mimeType) return { ok: false, message: 'This browser has no supported video recording format.' };

      let capture: Capture;
      try {
        capture = await args.capture();
      } catch (err) {
        return { ok: false, message: err instanceof CaptureError || err instanceof Error ? err.message : 'This source cannot be recorded.' };
      }

      const id = `rec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const session: RecordingSession = {
        id,
        title: args.title.slice(0, 80) || 'Recording',
        sourceKind: args.sourceKind,
        sourceId: args.sourceId,
        sourceLabel: /^https?:|^rtsp/i.test(args.sourceLabel) ? redactUrl(args.sourceLabel) : args.sourceLabel,
        startedAt: Date.now(),
        status: 'recording',
        segmentSeconds: cfg.segmentSeconds,
        mimeType,
        segmentCount: 0,
        bytesTotal: 0,
        toDrive: args.toDrive,
      };
      await store.putSession(session);

      let count = 0;
      let bytes = 0;
      const segmenter = new Segmenter(
        capture.stream,
        { segmentMs: cfg.segmentSeconds * 1000, mimeType, videoBitsPerSecond: cfg.videoBitsPerSecond },
        {
          onSegment: async (out) => {
            const seg: RecordingSegment = {
              id: `${id}_${out.index}`,
              sessionId: id,
              index: out.index,
              startedAt: out.startedAt,
              endedAt: out.endedAt,
              bytes: out.blob.size,
              mimeType: out.mimeType || mimeType,
              status: args.toDrive ? 'pending' : 'local',
              attempts: 0,
            };
            try {
              await store.putSegment(seg, out.blob);
            } catch {
              await store.appendLog({ level: 'error', code: 'storage_failed', message: 'A segment could not be saved. This device may be out of storage.', sessionId: id });
              void stopRecording(id, 'This device ran out of storage.');
              return;
            }
            count++;
            bytes += out.blob.size;
            const latest = await store.getSession(id);
            if (latest) await store.putSession({ ...latest, segmentCount: count, bytesTotal: bytes });
            if (args.toDrive) {
              await store.appendLog({ level: 'info', code: 'segment_saved', message: `Saved segment ${out.index + 1} (${out.blob.size >= 1048576 ? `${(out.blob.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(out.blob.size / 1024))} KB`}).`, sessionId: id, segmentId: seg.id });
              await uploadQueue.poke();
            }
            await refresh();
            // Stop before the device fills up, rather than losing the segment being written.
            const waiting = (await store.getSegments()).filter((s) => !s.blobRemoved && s.status !== 'uploaded').reduce((n, s) => n + s.bytes, 0);
            if (waiting > cfg.localLimitMb * 1024 * 1024) void stopRecording(id, `The ${cfg.localLimitMb} MB limit for recordings waiting on this device was reached.`);
          },
          onError: (e) => void stopRecording(id, e.message),
        }
      );

      let wakeLock: Active['wakeLock'] = null;
      try {
        wakeLock = (await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen')) ?? null;
      } catch {
        // Optional; some browsers refuse without a gesture or on battery saver.
      }

      active.current.set(id, { segmenter, capture, wakeLock });
      setActiveIds(new Set(active.current.keys()));
      for (const track of capture.stream.getTracks()) {
        track.addEventListener('ended', () => {
          if (active.current.has(id)) void stopRecording(id, 'The video source stopped sending.');
        });
      }
      segmenter.start();
      await store.appendLog({
        level: 'info',
        code: 'recording_started',
        message: `Started recording "${session.title}" in ${cfg.segmentSeconds}-second segments${args.toDrive ? ', sending to Google Drive' : ', on this device only'}.`,
        sessionId: id,
      });
      await refresh();
      return { ok: true, sessionId: id };
    },
    [auth, store, uploadQueue, refresh, stopRecording]
  );

  const uploadNow = useCallback(async () => {
    await uploadQueue.poke({ flush: true });
    await refresh();
  }, [uploadQueue, refresh]);
  const retryFailed = useCallback(async () => {
    await uploadQueue.retryFailed();
    await refresh();
  }, [uploadQueue, refresh]);

  const deleteSession = useCallback(
    async (sessionId: string) => {
      if (active.current.has(sessionId)) await stopRecording(sessionId);
      await store.deleteSession(sessionId);
      await refresh();
    },
    [store, stopRecording, refresh]
  );

  const downloadSegment = useCallback(
    async (segmentId: string) => {
      const seg = (await store.getSegments()).find((s) => s.id === segmentId);
      const blob = await store.getBlob(segmentId);
      if (!seg || !blob) return;
      const session = await store.getSession(seg.sessionId);
      const name = `${(session?.title ?? 'recording').replace(/[^\w\- ]+/g, '').trim() || 'recording'}_${segmentFileName(seg)}`;
      // Cancelling the Android "save as" screen is not an error worth showing.
      await saveFile(blob, name).catch(() => undefined);
    },
    [store]
  );

  const getSegmentBlob = useCallback((id: string) => store.getBlob(id), [store]);

  const clearLog = useCallback(async () => {
    await store.clearLog();
    await refresh();
  }, [store, refresh]);

  const value = useMemo<RecordingContextValue>(
    () => ({
      supported: isRecordingSupported(),
      ready,
      settings,
      updateSettings,
      sessions,
      segments,
      log,
      queue,
      drive,
      activeIds,
      localBytes,
      connectDrive,
      disconnectDrive,
      startRecording,
      stopRecording,
      uploadNow,
      retryFailed,
      deleteSession,
      downloadSegment,
      getSegmentBlob,
      clearLog,
    }),
    [ready, settings, updateSettings, sessions, segments, log, queue, drive, activeIds, localBytes, connectDrive, disconnectDrive, startRecording, stopRecording, uploadNow, retryFailed, deleteSession, downloadSegment, getSegmentBlob, clearLog]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export function useRecording(): RecordingContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useRecording must be used inside RecordingProvider.');
  return v;
}
