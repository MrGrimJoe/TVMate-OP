import React, { useEffect, useRef, useState } from 'react';

export const PinPrompt: React.FC<{
  title: string;
  hint: string;
  onSubmit: (pin: string) => Promise<boolean>;
  onClose: () => void;
}> = ({ title, hint, onSubmit, onClose }) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await onSubmit(pin);
    setBusy(false);
    if (!ok) {
      setError('That PIN is not correct.');
      setPin('');
      input.current?.focus();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xs rounded-xl border border-white/10 bg-surface p-5"
      >
        <h2 className="text-base font-semibold text-label">{title}</h2>
        <p className="mt-1 text-xs text-label-2">{hint}</p>
        <label htmlFor="pin-input" className="sr-only">
          PIN
        </label>
        <input
          id="pin-input"
          ref={input}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          value={pin}
          onChange={(e) => {
            setPin(e.target.value.replace(/\D/g, ''));
            setError('');
          }}
          className="mt-4 h-12 w-full rounded-lg border border-white/10 bg-inset text-center text-lg tracking-[0.5em] text-label focus:border-accent-text"
        />
        {error && (
          <p role="alert" className="mt-2 text-xs text-amber-300">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 rounded-lg px-4 text-sm text-label-2 hover:bg-white/5">
            Cancel
          </button>
          <button
            type="submit"
            disabled={pin.length < 4 || busy}
            className="h-10 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-pressed disabled:opacity-50"
          >
            Unlock
          </button>
        </div>
      </form>
    </div>
  );
};
