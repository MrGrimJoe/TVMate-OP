import { startEdit } from '../../gallery/draft';
import { ChevronDown, ChevronRight, Download, RefreshCw, Trash2 } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { describeQueue } from '../../recording/describe';
import { logToCsv, logToJson } from '../../recording/logExport';
import { useRecording } from '../../recording/RecordingContext';
import { redirectUri } from '../../recording/driveAuth';
import { SEGMENT_SECONDS_OPTIONS, type RecordingSegment, type RecordingSession } from '../../recording/types';
import { Button, Field, Notice, PageHeader, Panel, StateDot, Tabs, formatBytes, formatClock, formatClockSeconds, formatDuration, inputClass } from '../ui/primitives';

type TabId = 'recordings' | 'uploads' | 'activity' | 'backup';

function download(name: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const SEGMENT_TONE: Record<RecordingSegment['status'], 'good' | 'warn' | 'bad' | 'idle' | 'active'> = {
  uploaded: 'good', pending: 'idle', uploading: 'active', failed: 'bad', local: 'idle',
};
const SEGMENT_LABEL: Record<RecordingSegment['status'], string> = {
  uploaded: 'In Drive', pending: 'Waiting', uploading: 'Uploading', failed: 'Failed', local: 'On this device',
};

export const RecordingsView: React.FC = () => {
  const { setSection } = useApp();
  const rec = useRecording();
  const [tab, setTab] = useState<TabId>('recordings');
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 pb-10 lg:p-6">
      <PageHeader
        title="Recordings"
        description="Camera and stream recordings, and their backup to Google Drive."
        actions={
          <span className="inline-flex items-center gap-2 rounded-md border border-white/[0.07] bg-surface px-3 py-2 text-sm text-label-2">
            <StateDot tone={rec.drive.connected ? 'good' : 'idle'} />
            {rec.drive.connected ? `Drive: ${rec.drive.email ?? 'connected'}` : 'Drive not connected'}
          </span>
        }
      />

      {!rec.supported && <Notice level="warning" title="This browser cannot record video">Recording needs MediaRecorder. Chrome, Edge and Firefox on a computer or Android support it. Safari on iPhone and iPad does not.</Notice>}

      <Tabs
        label="Recordings sections"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'recordings', label: 'Recordings', count: rec.sessions.length },
          { id: 'uploads', label: 'Uploads', count: rec.queue.pending + rec.queue.failed },
          { id: 'activity', label: 'Activity' },
          { id: 'backup', label: 'Backup' },
        ]}
      />

      {tab === 'recordings' && <RecordingsTab onBackup={() => setTab('backup')} goCameras={() => setSection('cameras')} now={now} />}
      {tab === 'uploads' && <UploadsTab now={now} onBackup={() => setTab('backup')} />}
      {tab === 'activity' && <ActivityTab />}
      {tab === 'backup' && <BackupTab />}
    </div>
  );
};

// ------------------------------------------------------------------ recordings

const RecordingsTab: React.FC<{ now: number; onBackup: () => void; goCameras: () => void }> = ({ now, goCameras }) => {
  const rec = useRecording();
  const [open, setOpen] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  if (rec.sessions.length === 0) {
    return (
      <Panel>
        <div className="mx-auto max-w-md py-8 text-center">
          <h2 className="text-base font-medium text-label">No recordings yet</h2>
          <p className="mt-2 text-sm leading-relaxed text-label-2">
            Open a camera or a stream and press Record. Pieces are saved here, and sent to Google Drive if you connect it on the Backup tab.
          </p>
          <div className="mt-5 flex justify-center"><Button onClick={goCameras}>Go to Cameras</Button></div>
        </div>
      </Panel>
    );
  }

  return (
    <ul className="space-y-3" aria-label="Recordings">
      {rec.sessions.map((s) => (
        <SessionRow
          key={s.id}
          session={s}
          segments={rec.segments.filter((g) => g.sessionId === s.id)}
          expanded={open === s.id}
          onToggle={() => setOpen(open === s.id ? null : s.id)}
          now={now}
          confirming={confirmDelete === s.id}
          onAskDelete={() => setConfirmDelete(s.id)}
          onCancelDelete={() => setConfirmDelete(null)}
          onDelete={() => { setConfirmDelete(null); void rec.deleteSession(s.id); }}
        />
      ))}
    </ul>
  );
};

const SessionRow: React.FC<{
  session: RecordingSession; segments: RecordingSegment[]; expanded: boolean; onToggle: () => void; now: number;
  confirming: boolean; onAskDelete: () => void; onCancelDelete: () => void; onDelete: () => void;
}> = ({ session, segments, expanded, onToggle, now, confirming, onAskDelete, onCancelDelete, onDelete }) => {
  const rec = useRecording();
  const { setSection } = useApp();
  const local = segments.filter((g) => !g.blobRemoved);
  const live = session.status === 'recording';
  const uploaded = segments.filter((g) => g.status === 'uploaded').length;
  const failed = segments.filter((g) => g.status === 'failed').length;
  const duration = (session.endedAt ?? now) - session.startedAt;
  const pct = segments.length ? Math.round((uploaded / segments.length) * 100) : 0;
  const Chevron = expanded ? ChevronDown : ChevronRight;

  return (
    <li className="rounded-lg bg-transparent">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3 p-4">
        <button type="button" onClick={onToggle} aria-expanded={expanded} aria-label={`${expanded ? 'Hide' : 'Show'} segments of ${session.title}`} className="order-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-label-2 hover:bg-white/5">
          <Chevron className="h-4 w-4" />
        </button>

        <div className="order-2 min-w-0 flex-1 basis-[11rem]">
          <div className="flex items-center gap-2">
            <StateDot tone={live ? 'bad' : session.status === 'failed' ? 'warn' : 'idle'} />
            <h3 className="min-w-0 break-words text-sm font-medium text-label sm:truncate">{session.title}</h3>
            {live && <span className="shrink-0 rounded bg-red-500/15 px-1.5 py-0.5 text-xs font-medium text-red-300">Recording</span>}
          </div>
          <p className="mt-0.5 text-[13px] leading-relaxed text-label-2 sm:truncate">
            {formatClock(session.startedAt)} · {formatDuration(duration)} · {session.segmentCount} segment{session.segmentCount === 1 ? '' : 's'} · {formatBytes(session.bytesTotal)} · {session.toDrive ? 'Google Drive' : 'This device'}
          </p>
          {session.lastError && <p className="mt-1 text-[13px] text-amber-300">{session.lastError}</p>}
        </div>

        <div className="order-3 flex shrink-0 items-center gap-1 sm:order-4">
          {live && <Button variant="danger" onClick={() => void rec.stopRecording(session.id)}>Stop</Button>}
          {!live && !confirming && local.length > 0 && (
            <Button variant="quiet" onClick={() => { startEdit(local.map((g) => `r:${g.id}`)); setSection('editor'); }}>Edit</Button>
          )}
          {confirming ? (
            <span className="flex items-center gap-1.5 text-sm">
              <span className="text-label-2">Delete?</span>
              <Button variant="danger" onClick={onDelete}>Delete</Button>
              <Button variant="quiet" onClick={onCancelDelete}>Keep</Button>
            </span>
          ) : (
            <button type="button" onClick={onAskDelete} aria-label={`Delete ${session.title}`} className="flex h-9 w-9 items-center justify-center rounded-md text-label-2 hover:bg-red-500/15 hover:text-red-300">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>

        {session.toDrive && segments.length > 0 && (
          <div className="order-4 w-full sm:order-3 sm:w-36 sm:shrink-0" aria-label={`${uploaded} of ${segments.length} segments uploaded`}>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-emerald-400" style={{ width: `${pct}%` }} /></div>
            <p className="mt-1 text-xs tabular-nums text-label-2">{uploaded} of {segments.length} in Drive{failed ? `, ${failed} failed` : ''}</p>
          </div>
        )}
      </div>

      {confirming && session.toDrive && (
        <p className="border-t border-white/[0.06] px-4 py-2.5 text-[13px] text-label-2">This removes the recording from TVMate. Files already in Google Drive are not deleted.</p>
      )}

      {expanded && (
        <div className="overflow-x-auto border-t border-white/[0.06]">
          {segments.length === 0 ? (
            <p className="p-4 text-sm text-label-2">No segments yet. The first appears after {session.segmentSeconds} seconds.</p>
          ) : (
            <table className="w-full min-w-[34rem] text-left text-sm">
              <thead className="text-xs text-label-2"><tr><th className="px-4 py-2 font-medium">#</th><th className="px-2 py-2 font-medium">Started</th><th className="px-2 py-2 font-medium">Length</th><th className="px-2 py-2 font-medium">Size</th><th className="px-2 py-2 font-medium">Status</th><th className="px-4 py-2" /></tr></thead>
              <tbody className="divide-y divide-white/[0.05]">
                {segments.map((g) => (
                  <tr key={g.id}>
                    <td className="px-4 py-2 tabular-nums text-label-2">{g.index + 1}</td>
                    <td className="px-2 py-2 tabular-nums">{new Date(g.startedAt).toLocaleTimeString()}</td>
                    <td className="px-2 py-2 tabular-nums">{formatDuration(g.endedAt - g.startedAt)}</td>
                    <td className="px-2 py-2 tabular-nums">{formatBytes(g.bytes)}</td>
                    <td className="px-2 py-2"><span className="inline-flex items-center gap-2"><StateDot tone={SEGMENT_TONE[g.status]} />{SEGMENT_LABEL[g.status]}</span>{g.lastError && g.status !== 'uploaded' && <span className="mt-0.5 block text-xs text-label-2">{g.lastError}</span>}</td>
                    <td className="px-4 py-2 text-right">
                      {!g.blobRemoved && (
                        <button type="button" onClick={() => void rec.downloadSegment(g.id)} aria-label={`Download segment ${g.index + 1}`} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-label-2 hover:bg-white/5 hover:text-label"><Download className="h-3.5 w-3.5" />Save</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </li>
  );
};

// ------------------------------------------------------------------ uploads

const UploadsTab: React.FC<{ now: number; onBackup: () => void }> = ({ now, onBackup }) => {
  const rec = useRecording();
  const qd = describeQueue(rec.queue, rec.settings, now, rec.drive.connected);
  const limit = rec.settings.localLimitMb * 1048576;
  const used = Math.min(100, Math.round((rec.localBytes / limit) * 100));
  const waiting = rec.segments.filter((g) => g.status === 'pending' || g.status === 'uploading' || g.status === 'failed');

  return (
    <div className="space-y-5">
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-medium text-label"><StateDot tone={qd.tone} />{qd.headline}</p>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-label-2">{qd.detail}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {qd.action === 'reconnect' && <Button variant="primary" onClick={() => void rec.connectDrive().catch(() => onBackup())} disabled={!rec.settings.driveClientId}>Reconnect Drive</Button>}
            {qd.action === 'reconnect' && !rec.settings.driveClientId && <Button onClick={onBackup}>Set up Drive</Button>}
            {qd.action === 'retry' && <Button variant="primary" icon={<RefreshCw className="h-4 w-4" />} onClick={() => void rec.retryFailed()}>Retry now</Button>}
            {qd.action === 'upload_now' && rec.drive.connected && <Button onClick={() => void rec.uploadNow()}>Upload now</Button>}
            {rec.queue.failed > 0 && qd.action !== 'retry' && <Button onClick={() => void rec.retryFailed()}>Retry {rec.queue.failed} failed</Button>}
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-white/[0.06] pt-4 sm:grid-cols-4">
          {[
            ['Waiting', String(rec.queue.pending)],
            ['In Drive', String(rec.queue.uploaded)],
            ['Failed', String(rec.queue.failed)],
            ['Waiting size', formatBytes(rec.queue.bytesPending)],
          ].map(([k, v]) => (
            <div key={k}><dt className="text-xs text-label-2">{k}</dt><dd className="mt-0.5 text-lg font-medium tabular-nums text-label">{v}</dd></div>
          ))}
        </dl>
      </Panel>

      <Panel title="Space on this device" description={`Recording stops if segments waiting here add up to more than ${rec.settings.localLimitMb} MB.`}>
        <div className="flex items-center gap-4">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={used} aria-valuemin={0} aria-valuemax={100} aria-label="Space used by recordings on this device">
            <div className={`h-full rounded-full ${used > 85 ? 'bg-amber-400' : 'bg-accent'}`} style={{ width: `${used}%` }} />
          </div>
          <p className="shrink-0 text-sm tabular-nums text-label-2">{formatBytes(rec.localBytes)} of {rec.settings.localLimitMb} MB</p>
        </div>
      </Panel>

      <Panel title="Waiting and failed segments">
        {waiting.length === 0 ? (
          <p className="text-sm text-label-2">Nothing is waiting.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <thead className="text-xs text-label-2"><tr><th className="py-2 pr-3 font-medium">Recording</th><th className="px-2 py-2 font-medium">Segment</th><th className="px-2 py-2 font-medium">Size</th><th className="px-2 py-2 font-medium">Tries</th><th className="px-2 py-2 font-medium">Status</th></tr></thead>
              <tbody className="divide-y divide-white/[0.05]">
                {waiting.map((g) => {
                  const s = rec.sessions.find((x) => x.id === g.sessionId);
                  const retryIn = g.nextAttemptAt && g.nextAttemptAt > now ? Math.ceil((g.nextAttemptAt - now) / 1000) : 0;
                  return (
                    <tr key={g.id}>
                      <td className="max-w-[12rem] truncate py-2 pr-3">{s?.title ?? 'Removed recording'}</td>
                      <td className="px-2 py-2 tabular-nums">{g.index + 1}</td>
                      <td className="px-2 py-2 tabular-nums">{formatBytes(g.bytes)}</td>
                      <td className="px-2 py-2 tabular-nums">{g.attempts}</td>
                      <td className="px-2 py-2"><span className="inline-flex items-center gap-2"><StateDot tone={SEGMENT_TONE[g.status]} /><span>{SEGMENT_LABEL[g.status]}{retryIn > 0 && <span className="text-label-2">{`, retry in ${retryIn}s`}</span>}</span></span>{g.lastError && <span className="mt-0.5 block text-xs text-label-2">{g.lastError}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
};

// ------------------------------------------------------------------ activity

const ActivityTab: React.FC = () => {
  const rec = useRecording();
  const [level, setLevel] = useState<'all' | 'problems'>('all');
  const [sessionId, setSessionId] = useState('all');
  const entries = useMemo(
    () => rec.log.filter((e) => (level === 'all' || e.level !== 'info') && (sessionId === 'all' || e.sessionId === sessionId)),
    [rec.log, level, sessionId]
  );
  const stamp = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Show" htmlFor="log-level">
          <select id="log-level" value={level} onChange={(e) => setLevel(e.target.value as 'all' | 'problems')} className={`${inputClass} w-44`}>
            <option value="all">Everything</option>
            <option value="problems">Warnings and errors</option>
          </select>
        </Field>
        <Field label="Recording" htmlFor="log-session">
          <select id="log-session" value={sessionId} onChange={(e) => setSessionId(e.target.value)} className={`${inputClass} w-56`}>
            <option value="all">All recordings</option>
            {rec.sessions.map((s) => <option key={s.id} value={s.id}>{s.title} ({formatClock(s.startedAt)})</option>)}
          </select>
        </Field>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button disabled={entries.length === 0} onClick={() => download(`tvmate-recording-log-${stamp}.csv`, logToCsv(entries), 'text/csv')}>Export CSV</Button>
          <Button disabled={entries.length === 0} onClick={() => download(`tvmate-recording-log-${stamp}.json`, logToJson(entries), 'application/json')}>Export JSON</Button>
          <Button variant="quiet" disabled={rec.log.length === 0} onClick={() => void rec.clearLog()}>Clear</Button>
        </div>
      </div>

      <Panel className="overflow-hidden !p-0">
        {entries.length === 0 ? (
          <p className="p-4 text-sm text-label-2">{rec.log.length === 0 ? 'Nothing has happened yet. Starting a recording or connecting Drive is logged here.' : 'No entries match this filter.'}</p>
        ) : (
          <ol className="divide-y divide-white/[0.05]" aria-label="Activity log">
            {entries.map((e) => (
              <li key={e.id} className="grid grid-cols-[6.5rem_1fr] gap-x-3 px-4 py-2.5 sm:grid-cols-[11rem_1fr]">
                <time dateTime={new Date(e.at).toISOString()} className="text-[13px] tabular-nums text-label-2">{formatClockSeconds(e.at)}</time>
                <p className="min-w-0 text-sm text-label">
                  <span className="mr-2 inline-flex items-center gap-1.5"><StateDot tone={e.level === 'error' ? 'bad' : e.level === 'warn' ? 'warn' : 'idle'} /><span className="sr-only">{e.level}</span></span>
                  {e.message}
                </p>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
};

// ------------------------------------------------------------------ backup settings

const BITRATES = [
  { value: 800_000, label: 'Low (about 6 MB a minute)' },
  { value: 1_500_000, label: 'Standard (about 11 MB a minute)' },
  { value: 3_000_000, label: 'High (about 22 MB a minute)' },
  { value: 6_000_000, label: 'Highest (about 45 MB a minute)' },
];

const BackupTab: React.FC = () => {
  const rec = useRecording();
  const s = rec.settings;
  const [copied, setCopied] = useState(false);
  const uri = redirectUri();

  return (
    <div className="space-y-5">
      <Panel title="Google Drive" description="Recordings go to a folder in your own Drive. TVMate can only see files it creates itself, never the rest of your Drive.">
        <div className="space-y-4">
          <Field label="OAuth client ID" htmlFor="client-id" hint="From your own Google Cloud project. Nothing is shared with anyone else, and TVMate has no server that sees your Drive.">
            <input id="client-id" value={s.driveClientId} onChange={(e) => void rec.updateSettings({ driveClientId: e.target.value.trim() })} spellCheck={false} placeholder="1234567890-abc.apps.googleusercontent.com" className={`${inputClass} font-[var(--font-mono)] text-[13px]`} />
          </Field>

          <div className="flex flex-wrap items-center gap-3">
            {rec.drive.connected ? (
              <Button onClick={() => void rec.disconnectDrive()}>Disconnect</Button>
            ) : (
              <Button variant="primary" disabled={!s.driveClientId || rec.drive.busy} onClick={() => void rec.connectDrive()}>{rec.drive.busy ? 'Waiting for Google…' : 'Connect Google Drive'}</Button>
            )}
            {rec.drive.connected && rec.drive.expiresAt && <p className="text-sm text-label-2">{rec.drive.email ? `${rec.drive.email}. ` : ''}Access lasts until {new Date(rec.drive.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, then you reconnect with one click.</p>}
          </div>
          {rec.drive.error && <Notice level="error">{rec.drive.error}</Notice>}

          <details className="rounded-md border border-white/[0.07]">
            <summary className="cursor-pointer px-3 py-2.5 text-sm text-label-2 hover:text-label">How to get a client ID</summary>
            <ol className="list-decimal space-y-2 border-t border-white/[0.07] px-3 py-3 pl-8 text-sm leading-relaxed text-label-2 marker:text-label-3">
              <li>In the Google Cloud console, create a project and turn on the Google Drive API.</li>
              <li>Under Credentials, create an OAuth client ID of type <span className="text-label">Web application</span>.</li>
              <li>
                Add this address as an authorised JavaScript origin: <code className="font-[var(--font-mono)] text-xs text-label">{location.origin}</code>
              </li>
              <li>
                Add this as an authorised redirect URI:{' '}
                <code className="break-all font-[var(--font-mono)] text-xs text-label">{uri}</code>{' '}
                <button type="button" className="text-accent-text hover:underline" onClick={() => { void navigator.clipboard?.writeText(uri); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? 'Copied' : 'Copy'}</button>
              </li>
              <li>Paste the client ID above. While the project is in testing mode, add your Google account as a test user.</li>
            </ol>
          </details>
        </div>
      </Panel>

      <Panel title="Recording" description="Changes apply to recordings you start from now on, except upload settings, which apply immediately.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Piece length" htmlFor="seg-len" hint="Each piece is a separate file you can play on its own.">
            <select id="seg-len" value={s.segmentSeconds} onChange={(e) => void rec.updateSettings({ segmentSeconds: Number(e.target.value) })} className={inputClass}>
              {SEGMENT_SECONDS_OPTIONS.map((n) => <option key={n} value={n}>{n < 60 ? `${n} seconds` : `${n / 60} minute${n === 60 ? '' : 's'}`}</option>)}
            </select>
          </Field>
          <Field label="Video quality" htmlFor="bitrate">
            <select id="bitrate" value={s.videoBitsPerSecond} onChange={(e) => void rec.updateSettings({ videoBitsPerSecond: Number(e.target.value) })} className={inputClass}>
              {BITRATES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
            </select>
          </Field>
        </div>
      </Panel>

      <Panel title="Uploading in batches" description="Pieces are held and sent together, which is gentler on the connection and on Drive.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Send when this many are ready" htmlFor="batch-size">
            <input id="batch-size" type="number" min={1} max={50} value={s.batchSize} onChange={(e) => void rec.updateSettings({ batchSize: Math.min(50, Math.max(1, Number(e.target.value) || 1)) })} className={`${inputClass} max-w-[8rem]`} />
          </Field>
          <Field label="Or after waiting" htmlFor="max-wait" hint="Whichever happens first.">
            <select id="max-wait" value={s.maxWaitSeconds} onChange={(e) => void rec.updateSettings({ maxWaitSeconds: Number(e.target.value) })} className={inputClass}>
              {[60, 120, 300, 600, 1800].map((n) => <option key={n} value={n}>{n / 60} minute{n === 60 ? '' : 's'}</option>)}
            </select>
          </Field>
          <Field label="Drive folder" htmlFor="folder" hint="Pieces go in this folder, then a folder per recording, then one per day.">
            <input id="folder" value={s.driveFolderName} onChange={(e) => void rec.updateSettings({ driveFolderName: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Space on this device" htmlFor="limit" hint="Recording stops before waiting pieces use more than this.">
            <select id="limit" value={s.localLimitMb} onChange={(e) => void rec.updateSettings({ localLimitMb: Number(e.target.value) })} className={inputClass}>
              {[256, 512, 1024, 2048, 5120].map((n) => <option key={n} value={n}>{n >= 1024 ? `${n / 1024} GB` : `${n} MB`}</option>)}
            </select>
          </Field>
        </div>
        <label className="mt-4 flex cursor-pointer items-start gap-3">
          <input type="checkbox" checked={s.keepLocalCopies} onChange={(e) => void rec.updateSettings({ keepLocalCopies: e.target.checked })} className="mt-1 h-4 w-4 accent-[var(--color-accent)]" />
          <span><span className="block text-sm font-medium text-label">Keep a copy on this device after upload</span><span className="block text-[13px] text-label-2">Off by default so recordings do not fill the device.</span></span>
        </label>
      </Panel>

      <Notice level="info" title="What to expect">
        Recording runs only while TVMate is open and the screen is on; phones pause web pages that are in the background. Drive access lasts about an hour before you reconnect. For round-the-clock recording, run a small recorder on a computer or Raspberry Pi instead (see the recording guide).
      </Notice>
    </div>
  );
};
