import { KeyRound, Lock, Plus, Shield, Trash2, Unlock, User } from 'lucide-react';
import React, { lazy, Suspense, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { AspectRatioMode } from '../../types/media';
import { useRecording } from '../../recording/RecordingContext';
import { PWAInstallButton } from '../pwa/PWAInstallButton';

const ProvidersPanel = lazy(() => import('../provider/ProvidersPanel'));

export const SettingsView: React.FC = () => {
  const {
    settings,
    profiles,
    updateSettings,
    setSection,
    setParentalPin,
    saveProfile,
    deleteProfile,
    resetAllAppData,
    vaultUnlocked,
    unlockVault,
    lockVault,
  } = useApp();
  const rec = useRecording();

  const [newProfileName, setNewProfileName] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  const [pinMsg, setPinMsg] = useState('');
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultMsg, setVaultMsg] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const handleAddProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;
    await saveProfile({
      id: `profile_${Date.now()}`,
      name: newProfileName.trim(),
      isKidSafe: false,
      createdAt: Date.now(),
    });
    setNewProfileName('');
  };

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    await setParentalPin(pinDraft);
    setPinMsg(pinDraft.trim() ? 'Parental PIN updated.' : 'Parental PIN cleared.');
    setPinDraft('');
  };

  const handleVaultUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultPassphrase.trim()) return;
    const ok = await unlockVault(vaultPassphrase);
    if (ok) {
      await updateSettings({ vaultEnabled: true });
      setVaultMsg('Encrypted vault unlocked for this session.');
      setVaultPassphrase('');
    } else {
      setVaultMsg('Passphrase did not match stored vault secrets.');
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 lg:p-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-label">Settings</h1>
        <p className="mt-0.5 text-xs text-label-2">
          Playback defaults, profiles, security vault, PWA installation, and browser compatibility.
        </p>
      </div>

      {/* Appearance */}
      <section className="rounded-xl border border-white/[0.08] bg-surface p-5 space-y-3" aria-labelledby="appearance-heading">
        <h2 id="appearance-heading" className="text-sm font-semibold text-label">Appearance</h2>
        <div role="radiogroup" aria-label="Appearance" className="inline-flex rounded-md border border-white/10 bg-canvas p-0.5">
          {([['dark', 'Dark'], ['light', 'Light'], ['system', 'Match device']] as const).map(([value, label]) => {
            const on = (settings.theme ?? 'dark') === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => void updateSettings({ theme: value })}
                className={`min-h-[36px] rounded px-3.5 text-sm font-medium transition-colors ${on ? 'bg-elevated text-label' : 'text-label-2 hover:text-label'}`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-label-2">Video players stay dark in every appearance.</p>
      </section>

      {/* Profiles */}
      {/* Appearance (experimental) */}
      <section className="rounded-xl border border-white/[0.08] bg-surface p-5 space-y-3">
        <h2 className="text-sm font-semibold text-label">Appearance</h2>
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">Interface style</legend>
          {(
            [
              ['standard', 'Standard', 'Clear panels and controls.'],
              ['recede', 'Recede (experimental)', 'Controls and chrome fade into the background so your content is what you see.'],
            ] as const
          ).map(([value, label, hint]) => (
            <label
              key={value}
              className={`cursor-pointer rounded-lg border p-3 text-xs transition-colors ${
                settings.appearance === value ? 'border-accent-text bg-hover' : 'border-white/10 hover:bg-white/[0.04]'
              }`}
            >
              <input
                type="radio"
                name="appearance"
                value={value}
                checked={settings.appearance === value}
                onChange={() => void updateSettings({ appearance: value })}
                className="sr-only"
              />
              <span className="block font-medium text-label">{label}</span>
              <span className="mt-0.5 block text-label-2">{hint}</span>
            </label>
          ))}
        </fieldset>
      </section>

      <section className="rounded-xl border border-white/[0.08] bg-surface p-5 space-y-4">
        <div className="flex items-center gap-2">
          <User className="h-4 w-4 text-accent-text" />
          <h2 className="text-sm font-semibold text-label">Profiles</h2>
        </div>

        <div className="flex flex-wrap gap-2">
          {profiles.map((p) => (
            <div
              key={p.id}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                settings.activeProfileId === p.id
                  ? 'border-accent-text bg-accent-text/15 text-white'
                  : 'border-white/10 bg-canvas text-label-2'
              }`}
            >
              <button
                type="button"
                onClick={() => void updateSettings({ activeProfileId: p.id })}
                className="font-medium"
              >
                {p.name}
              </button>
              {p.id !== 'profile_default' && (
                <button
                  type="button"
                  onClick={() => void deleteProfile(p.id)}
                  aria-label={`Delete profile ${p.name}`}
                  className="text-label-3 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handleAddProfile} className="flex gap-2">
          <input
            type="text"
            value={newProfileName}
            onChange={(e) => setNewProfileName(e.target.value)}
            placeholder="New profile name"
            className="h-9 min-w-0 flex-1 max-w-xs rounded-lg border border-white/10 bg-canvas px-3 text-xs text-label"
          />
          <button
            type="submit"
            className="inline-flex h-9 shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border border-white/10 bg-elevated px-3 text-xs font-medium text-label hover:bg-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Profile</span>
          </button>
        </form>
      </section>

      {/* Playback & Library Preferences */}
      <section className="rounded-xl border border-white/[0.08] bg-surface p-5 space-y-4">
        <h2 className="text-sm font-semibold text-label">Playback &amp; Library</h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-label-2">Default Aspect Ratio</label>
            <select
              value={settings.defaultAspectRatio}
              onChange={(e) =>
                void updateSettings({ defaultAspectRatio: e.target.value as AspectRatioMode })
              }
              className="h-10 w-full rounded-lg border border-white/10 bg-canvas px-3 text-xs text-label"
            >
              <option value="fit">Fit (Preserve Aspect)</option>
              <option value="fill">Fill Screen</option>
              <option value="cover">Cover / Crop</option>
              <option value="16:9">Force 16:9</option>
              <option value="4:3">Force 4:3</option>
              <option value="21:9">Force 21:9</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs text-label-2">Default Camera Grid</label>
            <select
              value={settings.cameraDefaultLayout}
              onChange={(e) =>
                void updateSettings({
                  cameraDefaultLayout: Number(e.target.value) as 1 | 2 | 4 | 9 | 16,
                })
              }
              className="h-10 w-full rounded-lg border border-white/10 bg-canvas px-3 text-xs text-label"
            >
              <option value={1}>Single Camera (1x)</option>
              <option value={2}>2-Camera Split</option>
              <option value={4}>4-Camera Quad</option>
              <option value={9}>9-Camera Grid</option>
              <option value={16}>16-Camera Wall</option>
            </select>
          </div>
        </div>

        <div className="space-y-2.5 pt-1 text-xs text-label">
          <label className="flex items-center justify-between gap-4">
            <span>Auto-reconnect dropped live streams (up to 3 attempts)</span>
            <input
              type="checkbox"
              checked={settings.autoReconnect}
              onChange={(e) => void updateSettings({ autoReconnect: e.target.checked })}
              className="accent-accent-text"
            />
          </label>
          <label className="flex items-center justify-between gap-4">
            <span>Prefer Low-Latency HLS mode</span>
            <input
              type="checkbox"
              checked={settings.preferLowLatencyHls}
              onChange={(e) => void updateSettings({ preferLowLatencyHls: e.target.checked })}
              className="accent-accent-text"
            />
          </label>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button type="button" onClick={() => setSection('camera-setup')} className="min-h-[44px] text-accent-text hover:underline">
              Add a camera
            </button>
            <button type="button" onClick={() => setSection('recordings')} className="min-h-[44px] text-accent-text hover:underline">
              Recordings and Drive backup
            </button>
          </div>
        </div>
      </section>

      {/* Security, Encrypted Vault & Parental Controls */}
      <section className="rounded-xl border border-white/[0.08] bg-surface p-5 space-y-5">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-accent-text" />
          <h2 className="text-sm font-semibold text-label">
            Security Vault &amp; Parental Controls
          </h2>
        </div>

        {/* Web Crypto Encrypted Vault */}
        <div className="rounded-lg border border-white/[0.07] bg-inset p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-label">
              <KeyRound className="h-3.5 w-3.5 text-accent-text" />
              Web Crypto AES-GCM Credential Vault
            </span>
            <span className="text-xs text-label-2">
              {vaultUnlocked ? 'Unlocked' : settings.vaultEnabled ? 'Locked' : 'Session-only secrets'}
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-label-2">
            Enable vault encryption with a passphrase to persist provider passwords in IndexedDB using PBKDF2 + AES-GCM. Note: Browser-side encryption protects stored records at rest against casual inspection, but does not make a compromised device or origin completely secure.
          </p>

          {vaultUnlocked ? (
            <button
              type="button"
              onClick={lockVault}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-elevated px-3 py-1.5 text-xs font-medium text-label hover:bg-hover"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Lock Vault</span>
            </button>
          ) : (
            <form onSubmit={handleVaultUnlock} className="flex flex-wrap gap-2">
              <input
                type="password"
                value={vaultPassphrase}
                onChange={(e) => setVaultPassphrase(e.target.value)}
                placeholder="Enter or create vault passphrase"
                className="h-9 flex-1 min-w-[200px] rounded-lg border border-white/10 bg-canvas px-3 text-xs text-label"
              />
              <button
                type="submit"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-medium text-white hover:bg-accent-pressed"
              >
                <Unlock className="h-3.5 w-3.5" />
                <span>Unlock Vault</span>
              </button>
            </form>
          )}
          {vaultMsg && <p className="text-xs text-accent-text">{vaultMsg}</p>}
        </div>

        {/* Parental PIN */}
        <form onSubmit={handleSetPin} className="space-y-2">
          <label className="block text-xs font-medium text-label-2">
            Parental Control PIN {settings.parentalPinHash ? '(Configured)' : '(Not set)'}
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              type="password"
              inputMode="numeric"
              value={pinDraft}
              onChange={(e) => setPinDraft(e.target.value)}
              placeholder="Set new PIN (leave blank & save to clear)"
              className="h-9 flex-1 min-w-[200px] rounded-lg border border-white/10 bg-canvas px-3 text-xs text-label"
            />
            <button
              type="submit"
              className="h-9 rounded-lg border border-white/10 bg-elevated px-3.5 text-xs font-medium text-label hover:bg-hover"
            >
              Save PIN
            </button>
          </div>
          {pinMsg && <p className="text-xs text-label-2">{pinMsg}</p>}
        </form>
      </section>

      {/* Google Drive sign-in (recordings backup) */}
      <section className="rounded-xl border border-white/[0.08] bg-surface p-5 space-y-3" aria-labelledby="drive-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="drive-heading" className="text-sm font-semibold text-label">Google Drive</h2>
          <span className="text-xs text-label-2">
            {rec.drive.connected ? `Connected${rec.drive.email ? `: ${rec.drive.email}` : ''}` : 'Not connected'}
          </span>
        </div>
        <p className="text-xs text-label-2">Recordings are backed up to a folder in your own Drive. TVmate can only see files it creates.</p>
        <input
          aria-label="Google OAuth client ID"
          value={rec.settings.driveClientId}
          onChange={(e) => void rec.updateSettings({ driveClientId: e.target.value.trim() })}
          spellCheck={false}
          placeholder="OAuth client ID (1234567890-abc.apps.googleusercontent.com)"
          className="w-full rounded-md border border-white/10 bg-canvas px-3 py-2 font-[var(--font-mono)] text-[13px] text-label"
        />
        <div className="flex flex-wrap items-center gap-3">
          {rec.drive.connected ? (
            <button type="button" onClick={() => void rec.disconnectDrive()} className="inline-flex h-9 items-center rounded-lg border border-white/10 bg-elevated px-3 text-xs font-medium text-label hover:bg-hover">Disconnect</button>
          ) : (
            <button
              type="button"
              disabled={!rec.settings.driveClientId || rec.drive.busy}
              onClick={() => void rec.connectDrive()}
              className="inline-flex h-9 items-center rounded-lg bg-accent px-3.5 text-xs font-medium text-white hover:bg-accent-pressed disabled:opacity-50"
            >
              {rec.drive.busy ? 'Waiting for Google…' : 'Sign in with Google Drive'}
            </button>
          )}
          <span className="text-xs text-label-3">Step-by-step setup is under Recordings, Backup.</span>
        </div>
        {rec.drive.error && <p role="alert" className="text-xs text-red-300">{rec.drive.error}</p>}
      </section>

      {/* Browser Compatibility & PWA Installation */}
      <section className="rounded-xl border border-white/[0.08] bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-label">
              Progressive Web App &amp; Protocol Compatibility
            </h2>
            <p className="mt-0.5 text-xs text-label-2">
              Honest browser engine capability matrix for this device.
            </p>
          </div>
          <PWAInstallButton variant="settings" />
        </div>

        <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.06] bg-inset text-xs">
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="text-label">HLS (.m3u8)</span>
            <span className="text-emerald-400">Supported (HLS.js MSE / Native Safari)</span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="text-label">MPEG-DASH (.mpd)</span>
            <span className="text-emerald-400">Supported (dash.js MSE)</span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="text-label">MP4 / WebM / MP3 / AAC / WAV</span>
            <span className="text-emerald-400">Supported (HTML5 Media API)</span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="text-label">WebRTC (WHEP) &amp; MJPEG Cameras</span>
            <span className="text-emerald-400">Supported (CORS / signaling permitting)</span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-2.5">
            <span className="text-label">RTSP / RTP / Raw UDP</span>
            <span className="text-amber-400">Requires HLS or WebRTC Gateway Bridge</span>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.07] pt-4">
          <span className="text-xs text-label-2">
            Clear all sources, cached catalogs, favorites, history, and vault secrets from IndexedDB.
          </span>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20"
            >
              Reset Local Data
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-lg border border-white/10 px-3 py-2 text-xs text-label-2"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await resetAllAppData();
                  setConfirmReset(false);
                }}
                className="rounded-lg bg-red-600 px-3 py-2 text-xs font-medium text-white hover:bg-red-700"
              >
                Confirm Wipe
              </button>
            </div>
          )}
        </div>
      </section>

      <Suspense fallback={null}>
        <ProvidersPanel />
      </Suspense>
    </div>
  );
};
