import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { cloudPick, cloudRead, cloudWrite, isIosHost } from '../../platform/host';
import { useRecording } from '../../recording/RecordingContext';
import { driveSync, syncThrough } from '../../security/sync';

const button = 'h-9 rounded-lg bg-label px-3.5 text-xs font-medium text-canvas disabled:opacity-50';
const input = 'w-full rounded-md border border-white/10 bg-canvas px-3 py-2 text-[13px] text-label';

export const SyncPanel: React.FC = () => {
  const rec = useRecording();
  const { settings, parentalUnlocked } = useApp();
  const [pass, setPass] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  // Sync brings in sources and settings, so a locked parental PIN blocks it.
  const locked = Boolean(settings.parentalPinHash) && !parentalUnlocked;

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setMsg('Syncing…');
    try {
      await task();
      setMsg('Synced. Restart TVMate to see new items.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Sync failed.');
    }
    setBusy(false);
  };

  const icloud = () => run(() => syncThrough(pass, async () => (await cloudRead()).text, async (t) => { await cloudWrite(t); }));

  return (
    <section className="py-2 space-y-3" aria-labelledby="sync-heading">
      <h2 id="sync-heading" className="text-sm font-semibold text-label">Sync</h2>
      <p className="text-xs text-label-2">
        Sources, favorites, history and profiles are merged into one encrypted file. Use the same passphrase on every device.
        Things you delete are not removed from other devices.
      </p>
      {locked && <p className="text-xs text-label-2">Unlock under Parental lock first.</p>}
      <input type="password" aria-label="Sync passphrase" placeholder="Passphrase (8 characters or more)" value={pass}
        onChange={(e) => setPass(e.target.value)} className={input} />

      {isIosHost() && (
        <div className="space-y-2 border-t border-white/[0.07] pt-3">
          <h3 className="text-sm text-label">iCloud Drive</h3>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={busy}
              onClick={() => void cloudPick().then((r) => setMsg(r.name ? `Folder: ${r.name}` : 'No folder chosen.'))}>Choose folder</button>
            <button type="button" className={button} disabled={busy || locked || pass.length < 8} onClick={() => void icloud()}>Sync with iCloud</button>
          </div>
        </div>
      )}

      <div className="space-y-2 border-t border-white/[0.07] pt-3">
        <h3 className="text-sm text-label">Google Drive</h3>
        <input aria-label="Google OAuth client ID for sync" placeholder="OAuth client ID" value={rec.settings.driveClientId}
          onChange={(e) => void rec.updateSettings({ driveClientId: e.target.value.trim() })} className={input} />
        <button type="button" className={button} disabled={busy || locked || pass.length < 8 || !rec.settings.driveClientId}
          onClick={() => void run(() => driveSync(rec.settings.driveClientId, pass))}>Sync with Google Drive</button>
      </div>
      {msg && <p role="status" className="text-xs text-label-2">{msg}</p>}
    </section>
  );
};
