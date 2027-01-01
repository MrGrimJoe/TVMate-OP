import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { deviceLockReady, verifyDeviceLock } from '../../security/deviceAuth';

const button = 'min-h-[44px] rounded-lg px-4 text-sm font-medium';

/** Asks for the parental PIN or the device password. */
export const UnlockForm: React.FC = () => {
  const { settings, verifyParentalPin, unlockParental } = useApp();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const [blocked, setBlocked] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (blocked || !pin) return;
    if (await verifyParentalPin(pin)) return;
    setPin('');
    setTries(tries + 1);
    // Slows down guessing without locking a parent out for good.
    if ((tries + 1) % 5 === 0) {
      setBlocked(true);
      setError('Too many tries. Wait 30 seconds.');
      window.setTimeout(() => { setBlocked(false); setError(''); }, 30_000);
    } else setError('That PIN is not right.');
  };

  return (
    <div className="space-y-3">
      {deviceLockReady() && (
        <button type="button" data-nav-focusable="true" autoFocus className={`${button} w-full bg-label text-canvas`}
          onClick={async () => { if (await verifyDeviceLock()) unlockParental(); else setError('The device did not confirm it.'); }}>
          Use device password
        </button>
      )}
      {settings.parentalPinHash && (
        <form onSubmit={submit} className="flex gap-2">
          <input type="password" inputMode="numeric" autoComplete="off" aria-label="Parental PIN" placeholder="Parental PIN" data-nav-focusable="true"
            value={pin} onChange={(e) => setPin(e.target.value)} autoFocus={!deviceLockReady()}
            className="h-11 min-w-0 flex-1 rounded-lg border border-white/10 bg-canvas px-3 text-sm text-label" />
          <button type="submit" data-nav-focusable="true" disabled={blocked} className={`${button} bg-elevated text-label disabled:opacity-50`}>Unlock</button>
        </form>
      )}
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    </div>
  );
};
