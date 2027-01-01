import qrcode from 'qrcode-generator';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { localDb } from '../../db/indexedDb';
import { newPairCode, pairText, receive, send, type PairAck, type PairCode, type PairOffer } from '../../pair/pair';
import { Button } from '../ui/primitives';

const Qr: React.FC<{ text: string }> = ({ text }) => {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const size = qr.getModuleCount();
    let path = '';
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
    return { size, path };
  }, [text]);
  return (
    <svg data-qr={text.length} viewBox={`-4 -4 ${size + 8} ${size + 8}`} className="mx-auto h-64 w-64 rounded-md bg-white" role="img" aria-label="Login code" shapeRendering="crispEdges">
      <path d={path} fill="#000" />
    </svg>
  );
};

/** The TV's side: show a code, wait for the phone, save what it sends and say whether it worked. */
export const TvLogin: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { sources, saveSource, deleteSource, setSection, settings, updateSettings } = useApp();
  const [code, setCode] = useState<PairCode | null>(null);
  const [message, setMessage] = useState('');
  const [round, setRound] = useState(0);
  const app = useRef({ sources, saveSource, deleteSource });
  app.current = { sources, saveSource, deleteSource };

  useEffect(() => {
    if (!crypto.subtle) return setMessage('This TV can’t do phone login securely. Sign in with the remote instead.');
    const stop = new AbortController();
    const next = newPairCode();
    setCode(next);
    setMessage('');
    (async () => {
      const offer = await receive<PairOffer>(next, 'offer', stop.signal, 10 * 60 * 1000);
      if (stop.signal.aborted) return;
      setCode(null);
      if (!offer) return setMessage('The code expired.');
      setMessage(`Signing in to ${offer.source.name}…`);
      let ack: PairAck;
      const before = app.current.sources.find((s) => s.id === offer.source.id);
      try {
        const res = await app.current.saveSource(offer.source, {
          plainSecret: offer.secret || undefined,
          rememberOnDevice: true,
          syncAfterSave: true,
        });
        ack = { ok: res.ok, message: res.message };
        // A TV that already has a PIN keeps it, so pairing cannot be used to replace it.
        if (res.ok && offer.parentalPinHash && !settings.parentalPinHash) await updateSettings({ parentalPinHash: offer.parentalPinHash });
        if (res.ok) for (const f of offer.favorites) await localDb.saveFavorite(f);
        else if (before) await localDb.saveSource(before);
        else await app.current.deleteSource(offer.source.id);
      } catch (err) {
        ack = { ok: false, message: err instanceof Error ? err.message : 'The TV could not save it.' };
      }
      await send(next, 'ack', ack).catch(() => {});
      if (ack.ok) {
        onClose();
        setSection('home');
        // Favourites were written straight to storage; reload so they show.
        if (offer.favorites.length) window.location.reload();
      } else setMessage(ack.message);
    })();
    return () => stop.abort();
  }, [round]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Log in with your phone" onKeyDown={(e) => e.key === 'Escape' && onClose()} className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-6">
      <div className="w-full max-w-md space-y-4 rounded-lg border border-white/10 bg-surface p-6 text-center">
        <h2 className="text-lg font-semibold text-label">Log in with your phone</h2>
        {code && (
          <>
            <Qr text={pairText(code)} />
            <p className="text-sm text-label-2">On your phone, open TVMate, then Settings, Connections, Forward connection, and point the camera here.</p>
          </>
        )}
        {message && <p role="status" className="text-sm text-label">{message}</p>}
        <div className="flex justify-center gap-3">
          {!code && <Button onClick={() => setRound((n) => n + 1)}>New code</Button>}
          <Button onClick={onClose} autoFocus>Close</Button>
        </div>
      </div>
    </div>
  );
};
