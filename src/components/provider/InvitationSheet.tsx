import { AlertTriangle, CheckCircle2, Loader2, ShieldCheck, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useProvider } from '../../provider/ProviderContext';
import { INVITATION_ERROR_COPY, type InvitationPreview, type SharedFieldId } from '../../provider/types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9 ()-]{6,20}$/;
const RETRYABLE = new Set(['network', 'provider_unavailable', 'rate_limited', 'disclosure_changed']);

function formatDate(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

const ProviderLogo: React.FC<{ url?: string; name: string; size?: number }> = ({ url, name, size = 56 }) => {
  const [failed, setFailed] = useState(false);
  const initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return url && !failed ? (
    <img
      src={url}
      alt=""
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      loading="eager"
      decoding="async"
      onError={() => setFailed(true)}
      className="rounded-2xl bg-elevated object-contain"
      style={{ width: size, height: size }}
    />
  ) : (
    <div
      aria-hidden
      className="flex items-center justify-center rounded-2xl bg-elevated text-lg font-semibold text-label-2"
      style={{ width: size, height: size }}
    >
      {initials || '?'}
    </div>
  );
};

const ConsentForm: React.FC<{
  preview: InvitationPreview;
  onAccept: (c: { sharedFields: SharedFieldId[]; email?: string; phone?: string }) => void;
  onDecline: () => void;
}> = ({ preview, onAccept, onDecline }) => {
  const fields = preview.dataSharing.fields;
  const [optIn, setOptIn] = useState<Record<string, boolean>>({});
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [touched, setTouched] = useState(false);

  const included = (f: (typeof fields)[number]) => f.required || optIn[f.field] === true;
  const emailField = fields.find((f) => f.field === 'email');
  const phoneField = fields.find((f) => f.field === 'phone');
  const emailOk = !emailField || !included(emailField) || EMAIL_RE.test(email.trim());
  const phoneOk = !phoneField || !included(phoneField) || PHONE_RE.test(phone.trim());
  const expired = preview.expiresAt < Date.now();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!emailOk || !phoneOk || expired) return;
    const sharedFields = fields.filter(included).map((f) => f.field);
    onAccept({
      sharedFields,
      email: emailField && included(emailField) ? email.trim() : undefined,
      phone: phoneField && included(phoneField) ? phone.trim() : undefined,
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex items-start gap-3">
        <ProviderLogo url={preview.provider.logoUrl} name={preview.provider.name} />
        <div className="min-w-0">
          <h2 id="invite-title" className="text-lg font-semibold tracking-tight text-label">
            Connect to {preview.provider.name}?
          </h2>
          <p className="mt-0.5 text-xs text-label-2">
            This invitation will connect your TVmate OP app to this provider and activate the services below.
          </p>
        </div>
      </div>

      {preview.description && <p className="text-sm text-label-2">{preview.description}</p>}

      <div className="rounded-xl border border-white/[0.08] bg-inset p-3">
        <div className="text-[11px] font-medium uppercase tracking-wide text-label-3">You will receive</div>
        <div className="mt-1 text-sm font-medium text-label">{preview.entitlement.label}</div>
        {preview.entitlement.summary && <p className="mt-0.5 text-xs text-label-2">{preview.entitlement.summary}</p>}
        <p className="mt-2 text-xs text-label-3">
          {expired ? 'This invitation has expired.' : `Accept before ${formatDate(preview.expiresAt)}.`}
          {preview.entitlement.durationDays ? ` Service period: ${preview.entitlement.durationDays} days.` : ''}
        </p>
      </div>

      <fieldset className="rounded-xl border border-white/[0.08] bg-inset p-3">
        <legend className="flex items-center gap-1.5 px-1 text-[11px] font-medium uppercase tracking-wide text-label-3">
          <ShieldCheck size={12} aria-hidden /> Information shared with {preview.provider.name}
        </legend>
        {preview.dataSharing.purpose && <p className="mb-2 text-xs text-label-2">{preview.dataSharing.purpose}</p>}
        <ul className="space-y-2.5">
          {fields.map((f) => (
            <li key={f.field} className="text-sm">
              <label className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-[var(--color-accent)]"
                  checked={f.required || optIn[f.field] === true}
                  disabled={f.required}
                  onChange={(e) => setOptIn((p) => ({ ...p, [f.field]: e.target.checked }))}
                />
                <span>
                  <span className="text-label">
                    {f.label}
                    <span className="ml-1.5 text-[11px] text-label-3">{f.required ? 'Required' : 'Optional'}</span>
                  </span>
                  {f.description && <span className="block text-xs text-label-2">{f.description}</span>}
                </span>
              </label>
              {f.field === 'email' && included(f) && (
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  aria-label="Email address to share"
                  aria-invalid={touched && !emailOk}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-2 w-full rounded-lg border border-white/[0.1] bg-surface px-3 py-2 text-sm text-label outline-none focus:border-accent-text"
                />
              )}
              {f.field === 'phone' && included(f) && (
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  aria-label="Phone number to share"
                  aria-invalid={touched && !phoneOk}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 555 0100"
                  className="mt-2 w-full rounded-lg border border-white/[0.1] bg-surface px-3 py-2 text-sm text-label outline-none focus:border-accent-text"
                />
              )}
            </li>
          ))}
        </ul>
        <p className="mt-2.5 text-xs text-label-3">
          Your TVmate OP password and the media you watch are never shared.
          {preview.dataSharing.privacyPolicyUrl && (
            <>
              {' '}
              <a
                href={preview.dataSharing.privacyPolicyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent-text underline underline-offset-2"
              >
                Provider privacy policy
              </a>
            </>
          )}
        </p>
        {touched && (!emailOk || !phoneOk) && (
          <p role="alert" className="mt-2 text-xs text-red-300">
            Enter a valid {!emailOk ? 'email address' : 'phone number'} or untick that item.
          </p>
        )}
      </fieldset>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onDecline}
          className="rounded-xl border border-white/[0.1] px-4 py-3 text-sm font-medium text-label hover:bg-hover active:scale-[0.99]"
        >
          Decline
        </button>
        <button
          type="submit"
          disabled={expired}
          className="rounded-xl bg-accent px-5 py-3 text-sm font-semibold text-white hover:bg-accent-pressed active:scale-[0.99] disabled:opacity-50"
        >
          Accept and connect
        </button>
      </div>
      <p className="text-center text-xs text-label-3">
        Declining keeps the invitation unused. TVmate OP works fully without a provider.
      </p>
    </form>
  );
};

export const InvitationSheet: React.FC = () => {
  const { invitation, declineInvitation, acceptInvitation, retryPreview, returnToReview } = useProvider();
  const sheetRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<Element | null>(null);

  const open = invitation !== null;
  const phase = invitation?.phase;
  const busy = phase === 'loading' || phase === 'redeeming' || phase === 'provisioning';

  useEffect(() => {
    if (!open) return;
    previouslyFocused.current = document.activeElement;
    sheetRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // Escape means decline, but never while a redemption is already in flight.
      if (e.key === 'Escape' && phase !== 'redeeming' && phase !== 'provisioning') declineInvitation();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      (previouslyFocused.current as HTMLElement | null)?.focus?.();
    };
  }, [open, phase, declineInvitation]);

  const errorCopy = useMemo(
    () => (invitation?.errorCode ? INVITATION_ERROR_COPY[invitation.errorCode] : null),
    [invitation?.errorCode]
  );

  if (!invitation) return null;
  const preview = invitation.preview;
  const retryable = invitation.errorCode ? RETRYABLE.has(invitation.errorCode) : false;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" role="presentation">
      <div
        className="invite-backdrop absolute inset-0 bg-black/60"
        onClick={() => !busy && declineInvitation()}
        aria-hidden
      />
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-title"
        className="invite-sheet relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/[0.08] bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl outline-none sm:rounded-3xl"
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20 sm:hidden" aria-hidden />
        {!busy && (
          <button
            type="button"
            onClick={declineInvitation}
            aria-label="Close"
            className="absolute right-3 top-3 rounded-full p-2 text-label-2 hover:bg-hover hover:text-label"
          >
            <X size={18} />
          </button>
        )}

        {phase === 'loading' && (
          <div className="flex flex-col items-center gap-3 py-10" role="status">
            <Loader2 className="animate-spin text-accent-text" size={26} aria-hidden />
            <h2 id="invite-title" className="text-sm font-medium text-label">Checking invitation…</h2>
          </div>
        )}

        {phase === 'ready' && preview && (
          <ConsentForm preview={preview} onAccept={(c) => void acceptInvitation(c)} onDecline={declineInvitation} />
        )}

        {(phase === 'redeeming' || phase === 'provisioning') && (
          <div className="flex flex-col items-center gap-3 py-10 text-center" role="status" aria-live="polite">
            <Loader2 className="animate-spin text-accent-text" size={26} aria-hidden />
            <h2 id="invite-title" className="text-base font-semibold text-label">
              {phase === 'redeeming' ? 'Accepting invitation…' : 'Setting up your account…'}
            </h2>
            <p className="max-w-xs text-xs text-label-2">
              {phase === 'provisioning'
                ? `${preview?.provider.name ?? 'The provider'} is preparing your service. Keep this open; it usually takes under a minute.`
                : 'Please keep this open.'}
            </p>
          </div>
        )}

        {phase === 'success' && (
          <div className="flex flex-col items-center gap-3 py-6 text-center" role="status">
            <div className="rounded-full bg-emerald-500/15 p-3 text-emerald-300">
              <CheckCircle2 size={30} aria-hidden />
            </div>
            <h2 id="invite-title" className="text-lg font-semibold text-label">
              You're connected to {invitation.connection?.providerName ?? preview?.provider.name}
            </h2>
            <p className="max-w-xs text-sm text-label-2">
              {invitation.connection?.entitlement.label} is active and has been added to your sources.
            </p>
            <button
              type="button"
              onClick={declineInvitation}
              className="mt-2 w-full rounded-xl bg-accent px-5 py-3 text-sm font-semibold text-white hover:bg-accent-pressed"
            >
              Start watching
            </button>
          </div>
        )}

        {phase === 'error' && errorCopy && (
          <div className="flex flex-col items-center gap-3 py-6 text-center" role="alert">
            <div className="rounded-full bg-amber-500/15 p-3 text-amber-300">
              <AlertTriangle size={28} aria-hidden />
            </div>
            <h2 id="invite-title" className="text-lg font-semibold text-label">{errorCopy.title}</h2>
            <p className="max-w-xs text-sm text-label-2">{errorCopy.body}</p>
            {invitation.reference && (
              <p className="text-xs text-label-3">
                Reference: <span className="font-mono text-label-2">{invitation.reference}</span>
              </p>
            )}
            <div className="mt-2 flex w-full flex-col gap-2">
              {retryable && (
                <button
                  type="button"
                  onClick={preview && invitation.errorCode !== 'disclosure_changed' ? returnToReview : retryPreview}
                  className="rounded-xl bg-accent px-5 py-3 text-sm font-semibold text-white hover:bg-accent-pressed"
                >
                  Try again
                </button>
              )}
              <button
                type="button"
                onClick={declineInvitation}
                className="rounded-xl border border-white/[0.1] px-5 py-3 text-sm font-medium text-label hover:bg-hover"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
