import { Lock } from 'lucide-react';
import React from 'react';
import { useApp } from '../../context/AppContext';
import { deviceLockReady } from '../../security/deviceAuth';
import { UnlockForm } from './UnlockForm';

/** Shown when something age restricted was asked for. Playback starts once it is unlocked. */
export const ParentalGate: React.FC = () => {
  const { pendingPlay, cancelPendingPlay, settings, setSection, closePlayer } = useApp();
  if (!pendingPlay) return null;
  const configured = Boolean(settings.parentalPinHash) || deviceLockReady();
  return (
    <div role="dialog" aria-modal="true" aria-label="Parental lock" className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4">
      <div className="w-full max-w-sm space-y-4 rounded-xl border border-white/10 bg-surface p-5">
        <div className="flex items-center gap-2">
          <Lock className="h-5 w-5 text-label" />
          <h2 className="text-base font-semibold text-label">Age restricted</h2>
        </div>
        <p className="text-sm text-label-2">
          {configured ? `Unlock to watch ${pendingPlay.title}.` : 'Set a PIN under Settings, Parental lock, to watch age restricted titles.'}
        </p>
        {configured ? <UnlockForm /> : (
          <button type="button" data-nav-focusable="true" autoFocus className="min-h-[44px] w-full rounded-lg bg-label text-sm font-medium text-canvas"
            onClick={() => { cancelPendingPlay(); closePlayer(); setSection('settings'); }}>
            Open Settings
          </button>
        )}
        <button type="button" data-nav-focusable="true" onClick={cancelPendingPlay} className="min-h-[44px] w-full text-sm text-label-2">Cancel</button>
      </div>
    </div>
  );
};
