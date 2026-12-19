import { ShieldCheck } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  DRM_LABELS,
  DRM_SYSTEMS,
  probeDrmSupport,
  validateDrmConfig,
  type DrmSupportMap,
} from '../../player/drm';
import type { DrmConfig, DrmSystem } from '../../types/media';

export interface DrmFormState {
  system: DrmSystem | 'none';
  licenseServerUrl: string;
  certificateUrl: string;
  /** One "Name: value" header per line. */
  headersText: string;
  /** One "keyId:key" pair per line, 32 hex characters each. */
  clearKeysText: string;
}

export const EMPTY_DRM_FORM: DrmFormState = {
  system: 'none',
  licenseServerUrl: '',
  certificateUrl: '',
  headersText: '',
  clearKeysText: '',
};

/** Converts the form into a validated DrmConfig list, or a list of problems to show the user. */
export function drmFormToConfig(form: DrmFormState): { drm?: DrmConfig[]; errors: string[] } {
  if (form.system === 'none') return { errors: [] };

  const licenseHeaders: Record<string, string> = {};
  for (const line of form.headersText.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx > 0) licenseHeaders[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }

  const clearKeys: Record<string, string> = {};
  for (const line of form.clearKeysText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [kid, key] = trimmed.split(':');
    if (kid && key) clearKeys[kid] = key;
  }

  const result = validateDrmConfig({
    system: form.system,
    licenseServerUrl: form.licenseServerUrl.trim() || undefined,
    certificateUrl: form.certificateUrl.trim() || undefined,
    licenseHeaders: Object.keys(licenseHeaders).length ? licenseHeaders : undefined,
    clearKeys: Object.keys(clearKeys).length ? clearKeys : undefined,
  });

  return result.valid && result.config ? { drm: [result.config], errors: [] } : { errors: result.errors };
}

const fieldClass =
  'w-full rounded-lg border border-white/10 bg-canvas px-3 text-xs text-label placeholder:text-label-3 focus:border-accent-text focus:outline-none';

export const DrmFields: React.FC<{
  value: DrmFormState;
  onChange: (next: DrmFormState) => void;
}> = ({ value, onChange }) => {
  const [support, setSupport] = useState<DrmSupportMap | null>(null);

  useEffect(() => {
    let cancelled = false;
    void probeDrmSupport().then((map) => {
      if (!cancelled) setSupport(map);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const set = (patch: Partial<DrmFormState>) => onChange({ ...value, ...patch });
  const current = value.system === 'none' ? null : support?.[value.system];

  return (
    <fieldset className="space-y-3 rounded-lg border border-white/[0.08] bg-inset p-3.5">
      <legend className="flex items-center gap-1.5 px-1 text-xs font-medium text-label">
        <ShieldCheck className="h-3.5 w-3.5 text-accent-text" aria-hidden="true" />
        Protected content (DRM)
      </legend>

      <p className="text-[11px] leading-relaxed text-label-2">
        For streams you are entitled to watch. Enter the license details your provider gave you; they are used
        only for this playback and are not saved to your history.
      </p>

      <div>
        <label htmlFor="drm-system" className="mb-1 block text-xs font-medium text-label-2">
          DRM system
        </label>
        <select
          id="drm-system"
          value={value.system}
          onChange={(e) => set({ system: e.target.value as DrmFormState['system'] })}
          className={`${fieldClass} h-10`}
        >
          <option value="none">None (clear stream)</option>
          {DRM_SYSTEMS.map((sys) => (
            <option key={sys} value={sys}>
              {DRM_LABELS[sys]}
              {support ? (support[sys].supported ? '' : ' (not available here)') : ''}
            </option>
          ))}
        </select>
        {current && (
          <p
            className={`mt-1.5 text-[11px] ${current.supported ? 'text-emerald-400' : 'text-amber-300'}`}
            role="status"
          >
            {current.supported
              ? `${DRM_LABELS[value.system as DrmSystem]} is available in this browser.`
              : current.reason}
          </p>
        )}
      </div>

      {value.system !== 'none' && value.system !== 'clearkey' && (
        <div>
          <label htmlFor="drm-license" className="mb-1 block text-xs font-medium text-label-2">
            License server URL
          </label>
          <input
            id="drm-license"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={value.licenseServerUrl}
            onChange={(e) => set({ licenseServerUrl: e.target.value })}
            placeholder="https://license.example.com/widevine"
            className={`${fieldClass} h-10 font-[var(--font-mono)]`}
          />
        </div>
      )}

      {value.system === 'fairplay' && (
        <div>
          <label htmlFor="drm-cert" className="mb-1 block text-xs font-medium text-label-2">
            Application certificate URL
          </label>
          <input
            id="drm-cert"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={value.certificateUrl}
            onChange={(e) => set({ certificateUrl: e.target.value })}
            placeholder="https://license.example.com/fairplay.cer"
            className={`${fieldClass} h-10 font-[var(--font-mono)]`}
          />
        </div>
      )}

      {value.system === 'clearkey' && (
        <div>
          <label htmlFor="drm-keys" className="mb-1 block text-xs font-medium text-label-2">
            Key ID : key (hex, one pair per line)
          </label>
          <textarea
            id="drm-keys"
            rows={2}
            autoComplete="off"
            spellCheck={false}
            value={value.clearKeysText}
            onChange={(e) => set({ clearKeysText: e.target.value })}
            placeholder="00112233445566778899aabbccddeeff:0123456789abcdef0123456789abcdef"
            className={`${fieldClass} py-2 font-[var(--font-mono)]`}
          />
        </div>
      )}

      {value.system !== 'none' && value.system !== 'clearkey' && (
        <div>
          <label htmlFor="drm-headers" className="mb-1 block text-xs font-medium text-label-2">
            License request headers (optional, one “Name: value” per line)
          </label>
          <textarea
            id="drm-headers"
            rows={2}
            autoComplete="off"
            spellCheck={false}
            value={value.headersText}
            onChange={(e) => set({ headersText: e.target.value })}
            placeholder="Authorization: Bearer …"
            className={`${fieldClass} py-2 font-[var(--font-mono)]`}
          />
        </div>
      )}
    </fieldset>
  );
};
