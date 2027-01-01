import React, { useCallback, useEffect, useRef, useState } from 'react';
import { resolveSourceSecret } from '../../adapters/sourceRegistry';
import { useApp } from '../../context/AppContext';
import { offerFor, parsePairText, receive, send, type PairAck, type PairCode } from '../../pair/pair';
import type { MediaSource } from '../../types/media';
import { Button } from '../ui/primitives';
import { QrScanner } from '../ui/QrScanner';

/** A playlist imported from a file has no address, so there is nothing a TV could load. */
const canForward = (s: MediaSource) => Boolean(s.url);

/** The phone's side: scan the TV's code, pick a connection, send it, and remove it here once the TV has it. */
export const ForwardConnection: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { sources, favorites, deleteSource, settings } = useApp();
  const [code, setCode] = useState<PairCode | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  // Without the vault a password is forgotten when the app restarts, so it may have to be typed again.
  const [asking, setAsking] = useState<MediaSource | null>(null);
  const [typed, setTyped] = useState('');
  const stop = useRef(new AbortController());
  useEffect(() => {
    stop.current = new AbortController();
    return () => stop.current.abort();
  }, []);

  const scanned = useCallback((text: string) => {
    const found = parsePairText(text);
    if (found) setCode(found);
    else setMessage('That is not a TVMate login code. Press “Log in with phone” on the TV.');
  }, []);

  const forward = async (source: MediaSource, typedSecret?: string) => {
    let secret = typedSecret;
    if (secret === undefined) {
      try { secret = await resolveSourceSecret(source); } catch { return setAsking(source); }
    }
    setAsking(null);
    setBusy(true);
    setMessage('Sending…');
    try {
      await send(code!, 'offer', offerFor(source, secret, favorites, settings.parentalPinHash));
      setMessage('Waiting for the TV to sign in. Keep this open.');
      const ack = await receive<PairAck>(code!, 'ack', stop.current.signal, 5 * 60 * 1000);
      if (stop.current.signal.aborted) return;
      if (!ack) setMessage('The TV didn’t confirm, so nothing was removed from this phone. Check the TV.');
      else if (!ack.ok) setMessage(`The TV couldn’t sign in: ${ack.message} It is still on this phone.`);
      else {
        await deleteSource(source.id);
        setMessage(`${source.name} is now on the TV and has been removed from this phone.`);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'That did not work.');
    }
    setBusy(false);
  };

  if (!code && !message) return <QrScanner onResult={scanned} onClose={onClose} hint="Point the camera at the login code on the TV." />;

  return (
    <Panel onClose={onClose}>
      {asking && (
        <form onSubmit={(e) => { e.preventDefault(); void forward(asking, typed); }} className="space-y-2">
          <label htmlFor="forward-password" className="block text-sm text-label">Type the password for {asking.name}</label>
          <input id="forward-password" type="password" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} className="w-full rounded-lg border border-white/10 bg-surface px-3 py-2 text-sm text-label" />
          <Button type="submit" className="w-full" disabled={!typed}>Send to the TV</Button>
        </form>
      )}
      {code && !message && !asking && (
        <>
          <p className="text-sm text-label-2">The connection moves to the TV and is removed from this phone.</p>
          <ul className="space-y-2">
            {sources.map((s) => (
              <li key={s.id}>
                <Button className="w-full" disabled={busy || !canForward(s)} onClick={() => void forward(s)}>
                  {canForward(s) ? `Move ${s.name} to the TV` : `${s.name} (imported file, can’t be sent)`}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      {message && <p role="status" className="text-sm text-label">{message}</p>}
    </Panel>
  );
};

const Panel: React.FC<{ onClose: () => void; children: React.ReactNode }> = ({ onClose, children }) => (
  <div role="dialog" aria-modal="true" aria-label="Forward connection" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
    <div className="max-h-full w-full max-w-md space-y-3 overflow-y-auto rounded-lg border border-white/10 bg-surface p-4">
      <h2 className="text-sm font-semibold text-label">Forward connection</h2>
      {children}
      <Button onClick={onClose} className="w-full">Close</Button>
    </div>
  </div>
);
