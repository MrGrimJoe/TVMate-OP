import { useCallback, useEffect, useState } from 'react';
import { localDb } from '../db/indexedDb';
import { credentialVault, hashPin, pinHashNeedsUpgrade, verifyPinHash } from '../security/cryptoVault';
import type { AppSettings } from '../types/media';

/** Parental PIN state: unlock for the session, verify, and set. Older PIN hashes are upgraded on a correct entry. */
export function useParental(settings: AppSettings, updateSettings: (patch: Partial<AppSettings>) => Promise<void>) {
  const [parentalUnlocked, setParentalUnlocked] = useState(false);

  // An unlock does not outlast the evening.
  useEffect(() => {
    if (!parentalUnlocked) return;
    const id = window.setTimeout(() => setParentalUnlocked(false), 30 * 60_000);
    return () => window.clearTimeout(id);
  }, [parentalUnlocked]);

  const verifyParentalPin = useCallback(
    async (pin: string) => {
      if (!settings.parentalPinHash) {
        setParentalUnlocked(true);
        return true;
      }
      if (await verifyPinHash(pin, settings.parentalPinHash)) {
        setParentalUnlocked(true);
        // Quietly move older hashes to the current iteration count while the correct PIN is at hand.
        if (pinHashNeedsUpgrade(settings.parentalPinHash)) {
          void hashPin(pin).then((upgraded) => updateSettings({ parentalPinHash: upgraded })).catch(() => {});
        }
        return true;
      }
      return false;
    },
    [settings.parentalPinHash, updateSettings]
  );

  const lockParental = useCallback(() => setParentalUnlocked(false), []);
  /** For the device password, which is checked by the system. */
  const unlockParental = useCallback(() => setParentalUnlocked(true), []);

  const setParentalPin = useCallback(
    async (pin: string) => {
      if (!pin.trim()) {
        await updateSettings({ parentalPinHash: undefined });
        setParentalUnlocked(true);
        return;
      }
      const hashed = await hashPin(pin.trim());
      await updateSettings({ parentalPinHash: hashed });
      // Whoever just chose the PIN stays on the page; "Lock now" is there.
      setParentalUnlocked(true);
    },
    [updateSettings]
  );

  return { parentalUnlocked, verifyParentalPin, lockParental, unlockParental, setParentalPin };
}

/** Credential vault state. Unlocking re-keys an older vault at the current iteration count. */
export function useVault() {
  const [vaultUnlocked, setVaultUnlocked] = useState(false);

  const unlockVault = useCallback(async (passphrase: string) => {
    try {
      const secrets = await localDb.getVaultSecrets();
      const ok = await credentialVault.unlock(passphrase, secrets);
      setVaultUnlocked(ok);
      if (ok) {
        // Failure to re-key leaves the existing records untouched.
        void credentialVault
          .upgradeRecords(passphrase, secrets)
          .then(async (upgraded) => {
            for (const rec of upgraded) await localDb.saveVaultSecret(rec);
          })
          .catch(() => {});
      }
      return ok;
    } catch {
      setVaultUnlocked(false);
      return false;
    }
  }, []);

  const lockVault = useCallback(() => {
    credentialVault.lock();
    setVaultUnlocked(false);
  }, []);

  return { vaultUnlocked, unlockVault, lockVault };
}
