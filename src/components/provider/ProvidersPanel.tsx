import { Link2, Loader2, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import { useProvider } from '../../provider/ProviderContext';
import type { ConnectionStatus, ProviderConnection } from '../../provider/types';

const STATUS_LABEL: Record<ConnectionStatus, { text: string; cls: string }> = {
  active: { text: 'Active', cls: 'bg-emerald-500/15 text-emerald-300' },
  provisioning: { text: 'Setting up', cls: 'bg-sky-500/15 text-sky-300' },
  suspended: { text: 'Suspended', cls: 'bg-amber-500/15 text-amber-300' },
  revoked: { text: 'Revoked', cls: 'bg-red-500/15 text-red-300' },
  expired: { text: 'Expired', cls: 'bg-white/10 text-label-2' },
  failed: { text: 'Setup failed', cls: 'bg-red-500/15 text-red-300' },
};

const ConnectionRow: React.FC<{ c: ProviderConnection }> = ({ c }) => {
  const { disconnect } = useProvider();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const badge = STATUS_LABEL[c.status];

  const run = async () => {
    setBusy(true);
    const res = await disconnect(c.id);
    setNote(res.message);
    setBusy(false);
    setConfirming(false);
  };

  return (
    <li className="rounded-xl border border-white/[0.08] bg-inset p-3">
      <div className="flex items-center gap-3">
        {c.providerLogoUrl ? (
          <img
            src={c.providerLogoUrl}
            alt=""
            width={40}
            height={40}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-10 w-10 rounded-xl bg-elevated object-contain"
          />
        ) : (
          <div aria-hidden className="flex h-10 w-10 items-center justify-center rounded-xl bg-elevated text-sm font-semibold text-label-2">
            {c.providerName.slice(0, 2).toUpperCase()}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-medium text-label">{c.providerName}</span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>{badge.text}</span>
          </div>
          <div className="truncate text-xs text-label-2">
            {c.entitlement.label}
            {c.entitlement.expiresAt ? ` · until ${new Date(c.entitlement.expiresAt).toLocaleDateString()}` : ''}
          </div>
          {c.status === 'failed' && c.reference && (
            <div className="text-xs text-label-3">Reference: <span className="font-mono">{c.reference}</span></div>
          )}
        </div>
        {!confirming && (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="shrink-0 rounded-lg px-3 py-2 text-xs font-medium text-label-2 hover:bg-hover hover:text-label"
          >
            Disconnect
          </button>
        )}
      </div>
      {confirming && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
          <p className="flex-1 text-xs text-label-2">
            This removes {c.providerName}'s source from this device and tells the provider. Your other sources are untouched.
          </p>
          <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="rounded-lg px-3 py-2 text-xs text-label-2 hover:bg-hover">
            Cancel
          </button>
          <button type="button" onClick={run} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-60">
            {busy ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <Trash2 size={12} aria-hidden />}
            Disconnect
          </button>
        </div>
      )}
      {note && <p role="status" className="mt-2 text-xs text-label-2">{note}</p>}
    </li>
  );
};

export const ProvidersPanel: React.FC = () => {
  const { connections, openInvitation, providerApiAvailable, requestDeletion } = useProvider();
  const [input, setInput] = useState('');
  const [msg, setMsg] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = openInvitation(input);
    setMsg(res.ok ? '' : res.message ?? '');
    if (res.ok) setInput('');
  };

  return (
    <section className="space-y-4 rounded-xl border border-white/[0.08] bg-surface p-5" aria-labelledby="providers-heading">
      <div>
        <h2 id="providers-heading" className="flex items-center gap-2 text-sm font-semibold text-label">
          <Link2 size={16} aria-hidden /> Provider connections
        </h2>
        <p className="mt-0.5 text-xs text-label-2">
          Optional. If your IPTV provider sent you a TVmate OP invitation, open the link or paste it here. TVmate OP works fully without one.
        </p>
      </div>

      {connections.length > 0 && (
        <ul className="space-y-2">
          {connections.map((c) => (
            <ConnectionRow key={c.id} c={c} />
          ))}
        </ul>
      )}

      <form onSubmit={submit} className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Paste invitation link"
          aria-label="Invitation link"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-inset px-3 py-2 text-sm text-label outline-none focus:border-accent-text"
        />
        <button
          type="submit"
          disabled={!input.trim()}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-pressed disabled:opacity-50"
        >
          Review
        </button>
      </form>
      {msg && <p role="alert" className="text-xs text-red-300">{msg}</p>}
      {!providerApiAvailable && (
        <p className="text-xs text-label-3">Provider invitations are not enabled in this build.</p>
      )}

      {connections.length > 0 && providerApiAvailable && (
        <DeletionRequest request={requestDeletion} />
      )}
    </section>
  );
};

const DeletionRequest: React.FC<{ request: () => Promise<{ ok: boolean; message: string }> }> = ({ request }) => {
  const [state, setState] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [msg, setMsg] = useState('');
  const go = async () => {
    setState('busy');
    const r = await request();
    setMsg(r.message);
    setState('idle');
  };
  return (
    <div className="border-t border-white/[0.06] pt-3">
      {state === 'idle' && (
        <button type="button" onClick={() => setState('confirm')} className="text-xs text-label-2 underline underline-offset-2 hover:text-label">
          Request deletion of my provider-related data
        </button>
      )}
      {state !== 'idle' && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex-1 text-xs text-label-2">
            This asks TVmate OP to delete the data it holds about this installation and to notify your providers. Connections will be ended.
          </p>
          <button type="button" onClick={() => setState('idle')} disabled={state === 'busy'} className="rounded-lg px-3 py-2 text-xs text-label-2 hover:bg-hover">Cancel</button>
          <button type="button" onClick={go} disabled={state === 'busy'} className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-60">
            Send request
          </button>
        </div>
      )}
      {msg && <p role="status" className="mt-2 text-xs text-label-2">{msg}</p>}
    </div>
  );
};

export default ProvidersPanel;
