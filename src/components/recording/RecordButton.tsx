import { Circle, Square } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { Capture } from '../../recording/capture';
import { useRecording } from '../../recording/RecordingContext';
import { formatDuration } from '../ui/primitives';

interface Props {
  title: string;
  sourceKind: 'camera' | 'channel' | 'direct';
  sourceId?: string;
  sourceLabel: string;
  /** Produces the media to record; may throw a CaptureError with a message the person can act on. */
  getCapture: () => Capture | Promise<Capture>;
  /** When set, the button is disabled and this is the reason. */
  unavailableReason?: string;
  /** `overlay` sits on video in the player; `tile` sits in a camera card footer. */
  tone?: 'overlay' | 'tile';
}

export const RecordButton: React.FC<Props> = ({ title, sourceKind, sourceId, sourceLabel, getCapture, unavailableReason, tone = 'tile' }) => {
  const { setSection } = useApp();
  const rec = useRecording();
  const [open, setOpen] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [now, setNow] = useState(Date.now());
  const wrapRef = useRef<HTMLDivElement>(null);

  const session = rec.sessions.find((s) => s.status === 'recording' && (s.id === sessionId || (sourceId && s.sourceId === sourceId)));
  const recording = Boolean(session);

  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const start = async (toDrive: boolean) => {
    setError(null);
    setStarting(true);
    const res = await rec.startRecording({ title, sourceKind, sourceId, sourceLabel, toDrive, capture: getCapture });
    setStarting(false);
    if (res.ok) {
      setSessionId(res.sessionId);
      setOpen(false);
    } else {
      setError(res.message);
    }
  };

  const base =
    tone === 'overlay'
      ? 'h-10 rounded-lg bg-black/50 text-white hover:bg-white/15'
      : 'h-7 rounded text-label-2 hover:bg-white/5 hover:text-white';
  const disabled = Boolean(unavailableReason) || !rec.supported;
  const reason = unavailableReason ?? (!rec.supported ? 'This browser cannot record video.' : undefined);

  if (recording && session) {
    return (
      <button
        type="button"
        onClick={() => void rec.stopRecording(session.id)}
        aria-label={`Stop recording ${title}`}
        title="Stop recording"
        className={`flex items-center gap-1.5 px-2.5 text-xs font-medium tabular-nums ${tone === 'overlay' ? 'h-10 rounded-lg bg-red-600/90 text-white hover:bg-red-600' : 'h-7 rounded bg-red-500/20 text-red-300 hover:bg-red-500/30'}`}
      >
        <Square className="h-3 w-3 fill-current" aria-hidden="true" />
        {formatDuration(now - session.startedAt)}
      </button>
    );
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Record this feed"
        title={reason ?? 'Record this feed'}
        className={`flex items-center justify-center gap-1.5 px-2.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40 ${base}`}
      >
        <Circle className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
        {tone === 'overlay' && <span className="hidden sm:inline">Record</span>}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Record this feed"
          className={`absolute right-0 z-50 w-72 rounded-lg border border-white/10 bg-surface p-3 shadow-xl ${tone === 'overlay' ? 'top-full mt-2' : 'bottom-full mb-2'}`}
          onClick={(e) => e.stopPropagation()}
        >
          <p className="text-sm font-medium text-label">Record this feed</p>
          <p className="mt-0.5 text-xs leading-relaxed text-label-2">Recorded in {rec.settings.segmentSeconds}-second pieces while TVmate stays open.</p>
          <div className="mt-3 space-y-2">
            <button
              type="button"
              disabled={starting || !rec.drive.connected}
              onClick={() => void start(true)}
              className="w-full rounded-md border border-white/10 bg-elevated px-3 py-2 text-left hover:bg-hover disabled:opacity-50"
            >
              <span className="block text-sm font-medium text-label">Back up to Google Drive</span>
              <span className="block text-xs text-label-2">{rec.drive.connected ? `Sends each piece to ${rec.drive.email ?? 'your Drive'}.` : 'Not connected yet. Set it up in Recordings.'}</span>
            </button>
            <button
              type="button"
              disabled={starting}
              onClick={() => void start(false)}
              className="w-full rounded-md border border-white/10 bg-elevated px-3 py-2 text-left hover:bg-hover disabled:opacity-50"
            >
              <span className="block text-sm font-medium text-label">Save on this device</span>
              <span className="block text-xs text-label-2">Pieces stay here until you download or delete them.</span>
            </button>
          </div>
          {starting && <p className="mt-2 text-xs text-label-2">Starting…</p>}
          {error && <p role="alert" className="mt-2 text-xs leading-relaxed text-red-300">{error}</p>}
          {!rec.drive.connected && (
            <button type="button" onClick={() => { setOpen(false); setSection('recordings'); }} className="mt-2 text-xs text-accent-text hover:underline">
              Open Recordings
            </button>
          )}
        </div>
      )}
    </div>
  );
};
