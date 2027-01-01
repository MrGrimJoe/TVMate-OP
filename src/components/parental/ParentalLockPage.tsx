import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { canEnrollDeviceLock, deviceLockReady, enrollDeviceLock, forgetDeviceLock } from '../../security/deviceAuth';
import { hasNativeHost } from '../../platform/host';
import { UnlockForm } from './UnlockForm';

const field = 'h-11 w-full rounded-lg border border-white/10 bg-canvas px-3 text-sm text-label';
const button = 'min-h-[44px] rounded-lg px-4 text-sm font-medium';

export const ParentalLockPage: React.FC = () => {
  const { settings, setParentalPin, parentalUnlocked, lockParental } = useApp();
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [message, setMessage] = useState('');
  const [offerDevice, setOfferDevice] = useState(false);
  const [enrolled, setEnrolled] = useState(deviceLockReady);
  useEffect(() => { void canEnrollDeviceLock().then(setOfferDevice); }, []);

  const configured = Boolean(settings.parentalPinHash) || enrolled;
  // Changing or removing the lock needs the lock itself.
  if (configured && !parentalUnlocked) {
    return (
      <section className="max-w-sm space-y-3" aria-label="Parental lock">
        <h2 className="text-sm font-semibold text-label">Parental lock</h2>
        <p className="text-xs text-label-2">Unlock to change these settings.</p>
        <UnlockForm />
      </section>
    );
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,8}$/.test(pin)) return setMessage('Use 4 to 8 digits.');
    if (pin !== again) return setMessage('The two PINs do not match.');
    await setParentalPin(pin);
    setPin('');
    setAgain('');
    setMessage('PIN saved. Age restricted titles are now locked.');
  };

  return (
    <section className="max-w-sm space-y-4" aria-label="Parental lock">
      <h2 className="text-sm font-semibold text-label">Parental lock</h2>
      <p className="text-xs text-label-2">
        Adult categories, titles marked 18+ and ratings such as R or TV-MA ask for a PIN or the device password. Channels and groups you lock do too.
      </p>
      <form onSubmit={save} className="space-y-2">
        <input type="password" inputMode="numeric" autoComplete="new-password" data-nav-focusable="true" aria-label="New PIN"
          placeholder={settings.parentalPinHash ? 'New PIN' : 'Choose a PIN'} value={pin} onChange={(e) => setPin(e.target.value)} className={field} />
        <input type="password" inputMode="numeric" autoComplete="new-password" data-nav-focusable="true" aria-label="Repeat PIN"
          placeholder="Repeat PIN" value={again} onChange={(e) => setAgain(e.target.value)} className={field} />
        <button type="submit" data-nav-focusable="true" className={`${button} bg-label text-canvas`}>Save PIN</button>
      </form>
      {message && <p role="status" className="text-xs text-label-2">{message}</p>}

      {offerDevice && !enrolled && (
        <button type="button" data-nav-focusable="true" className={`${button} bg-elevated text-label`}
          onClick={async () => {
            if (!settings.parentalPinHash) return setMessage('Save a PIN first, as a fallback.');
            const ok = await enrollDeviceLock();
            setEnrolled(ok);
            setMessage(ok ? 'This device’s password now unlocks too.' : 'The device did not set it up.');
          }}>
          Also unlock with this device’s password
        </button>
      )}
      {enrolled && !hasNativeHost() && (
        <button type="button" className={`${button} bg-elevated text-label`} onClick={() => { forgetDeviceLock(); setEnrolled(false); }}>
          Stop using the device password
        </button>
      )}
      {enrolled && hasNativeHost() && <p className="text-xs text-label-2">This device’s screen lock also unlocks.</p>}

      <div className="flex gap-2">
        {parentalUnlocked && configured && <button type="button" data-nav-focusable="true" onClick={lockParental} className={`${button} bg-elevated text-label`}>Lock now</button>}
        {settings.parentalPinHash && <button type="button" data-nav-focusable="true" onClick={async () => { forgetDeviceLock(); setEnrolled(hasNativeHost() && enrolled); await setParentalPin(''); setMessage('PIN removed.'); }} className={`${button} text-red-300`}>Remove PIN</button>}
      </div>
    </section>
  );
};
