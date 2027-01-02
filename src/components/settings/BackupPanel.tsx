import { isIosHost, nativeShare } from '../../platform/host';
import React, { useRef, useState } from 'react';
import { collectBackup, openBackup, restoreBackup, sealBackup } from '../../security/backup';

export const BackupPanel: React.FC = () => {
  const [pass, setPass] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const button = 'rounded-lg border border-white/15 bg-surface px-4 py-2 text-xs font-medium text-label hover:bg-elevated disabled:opacity-50';

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setMsg('');
    try { await task(); } catch (err) { setMsg(err instanceof Error ? err.message : 'That did not work.'); }
    setBusy(false);
  };

  const save = () => run(async () => {
    if (isIosHost()) {
      nativeShare(`tvmate-backup-${new Date().toISOString().slice(0, 10)}.json`, await sealBackup(await collectBackup(), pass));
      setMsg('Keep the passphrase: it cannot be recovered.');
      return;
    }
    const url = URL.createObjectURL(new Blob([await sealBackup(await collectBackup(), pass)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `tvmate-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg('Backup saved. Keep the passphrase: it cannot be recovered.');
  });

  const restore = (picked: File) => run(async () => {
    await restoreBackup(await openBackup(await picked.text(), pass));
    window.location.reload();
  });

  return (
    <section className="space-y-3 py-2">
      <h2 className="text-sm font-semibold text-label">Backup</h2>
      <p className="text-xs text-label-2">
        Connections, cameras, favourites, history, profiles and settings in one encrypted file. Refresh each connection after restoring. Imported playlist files need importing again. A parental PIN already set here is kept.
      </p>
      <input
        type="password"
        value={pass}
        onChange={(e) => setPass(e.target.value)}
        placeholder="Passphrase (8 characters or more)"
        aria-label="Backup passphrase"
        autoComplete="new-password"
        className="w-full max-w-xs rounded-lg border border-white/10 bg-surface px-3 py-2 text-sm text-label"
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !pass} onClick={() => void save()} className={button}>Save backup</button>
        <button type="button" disabled={busy || !pass} onClick={() => file.current?.click()} className={button}>Restore backup</button>
      </div>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = '';
          if (picked) void restore(picked);
        }}
      />
      {msg && <p role="status" className="text-xs text-label-2">{msg}</p>}
    </section>
  );
};
