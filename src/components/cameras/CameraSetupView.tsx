import { ArrowLeft, ClipboardPaste, QrCode } from 'lucide-react';
import React, { useCallback, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { CAMERA_PRESETS } from '../../links/cameraPresets';
import { detectLink } from '../../links/detect';
import { probeUrl, type ProbeResult } from '../../net/diagnose';
import { firstUrlIn, takeCameraDraft, type CameraDraft } from '../../nav/drafts';
import { sanitizeUrl } from '../../security/cryptoVault';
import type { CameraConnectionType, CameraSource } from '../../types/media';
import { LiveImage } from '../media/LiveImage';
import { QrScanner } from '../ui/QrScanner';
import { Button, Field, Notice, PageHeader, Panel, Facts, inputClass } from '../ui/primitives';

const TYPE_OPTIONS: Array<{ value: CameraConnectionType; label: string; hint: string }> = [
  { value: 'hls', label: 'HLS (.m3u8)', hint: 'Plays directly. Best choice when a gateway offers it.' },
  { value: 'webrtc', label: 'WebRTC (WHEP)', hint: 'Lowest delay. Needs a WHEP address from a gateway.' },
  { value: 'mjpeg', label: 'MJPEG stream', hint: 'A continuous picture stream. Used by phone camera apps and many IP cameras.' },
  { value: 'snapshot', label: 'Snapshot (refreshing picture)', hint: 'A still image fetched every few seconds. Light on bandwidth.' },
  { value: 'mpegts', label: 'MPEG-TS (.ts)', hint: 'A raw transport stream over HTTP.' },
  { value: 'rtsp_gateway', label: 'RTSP, through a gateway', hint: 'Browsers cannot play RTSP. A gateway converts it to HLS or WebRTC.' },
];

function typeFromDetection(format: string): CameraConnectionType {
  switch (format) {
    case 'mjpeg': return 'mjpeg';
    case 'snapshot': return 'snapshot';
    case 'webrtc': return 'webrtc';
    case 'hls': return 'hls';
    case 'mpegts': return 'mpegts';
    default: return 'rtsp_gateway';
  }
}

export const CameraSetupView: React.FC = () => {
  const { cameras, saveCamera, setSection } = useApp();
  const [draft] = useState<CameraDraft | null>(() => takeCameraDraft());
  const existing = draft?.id ? cameras.find((c) => c.id === draft.id) : undefined;

  const [address, setAddress] = useState(existing?.address ?? draft?.address ?? '');
  const [name, setName] = useState(existing?.name ?? draft?.name ?? '');
  const [connType, setConnType] = useState<CameraConnectionType>(existing?.connectionType ?? draft?.connectionType ?? 'hls');
  const [typeTouched, setTypeTouched] = useState(Boolean(existing || draft?.connectionType));
  const [gateway, setGateway] = useState(existing?.gatewayUrl ?? draft?.gatewayUrl ?? '');
  const [username, setUsername] = useState(existing?.username ?? '');
  const [password, setPassword] = useState('');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [seconds, setSeconds] = useState(existing?.snapshotSeconds ?? 2);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  const [previewing, setPreviewing] = useState(false);

  const detection = useMemo(() => detectLink(address), [address]);
  const isImage = connType === 'mjpeg' || connType === 'snapshot';
  const needsGateway = connType === 'rtsp_gateway';

  // Follow the detected type until the person picks one themselves.
  const onAddressChange = (value: string) => {
    setAddress(value);
    setProbe(null);
    setPreviewing(false);
    const d = detectLink(value);
    if (d.valid && !typeTouched && d.family === 'camera') setConnType(typeFromDetection(d.format));
    if (d.valid && !name && d.camera?.brand) setName(d.camera.brand);
  };

  const onScan = useCallback((text: string) => {
    setScanning(false);
    onAddressChange(firstUrlIn(text));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeTouched, name]);

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) onAddressChange(firstUrlIn(text));
    } catch {
      setError('The browser did not allow reading the clipboard. Paste into the field instead.');
    }
  };

  const runCheck = async () => {
    const target = needsGateway && gateway.trim() ? gateway.trim() : detection.url || address;
    setProbing(true);
    const r = await probeUrl(target);
    setProbe(r);
    setProbing(false);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) return setError('Give the camera a name.');
    const target = detection.valid ? detection.url : address;
    const check = sanitizeUrl(target);
    if (!check.valid) return setError(check.error || 'The camera address is not valid.');
    if (gateway.trim()) {
      const gw = sanitizeUrl(gateway);
      if (!gw.valid) return setError(`Gateway address: ${gw.error}`);
    }
    if (needsGateway && !gateway.trim()) {
      // Allowed, but flagged on the tile as waiting for a gateway.
    }
    const cam: CameraSource = {
      id: existing?.id ?? `cam_${Date.now()}`,
      name: name.trim(),
      address: check.url,
      connectionType: connType,
      gatewayUrl: gateway.trim() || undefined,
      snapshotSeconds: connType === 'snapshot' ? Math.min(60, Math.max(1, Number(seconds) || 2)) : undefined,
      username: username.trim() || undefined,
      hasEncryptedSecret: existing?.hasEncryptedSecret,
      secretRefId: existing?.secretRefId,
      description: description.trim() || undefined,
      previewImage: existing?.previewImage,
      favorite: existing?.favorite ?? false,
      order: existing?.order ?? cameras.length,
      status: needsGateway && !gateway.trim() ? 'gateway_required' : 'idle',
    };
    await saveCamera(cam, password.trim() || undefined);
    setSection('cameras');
  };

  const blockers = detection.requirements.filter((r) => r.level === 'blocker' && !(needsGateway && /gateway/i.test(r.text)));
  const brandPreset = detection.camera;

  return (
    <form onSubmit={save} className="mx-auto max-w-6xl space-y-6 p-4 pb-10 lg:p-6" noValidate>
      <div>
        <button type="button" onClick={() => setSection('cameras')} className="mb-3 inline-flex items-center gap-1.5 text-sm text-label-2 hover:text-label">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Cameras
        </button>
        <PageHeader
          title={existing ? `Edit ${existing.name}` : 'Add a camera'}
          description="Paste the camera's address and TVmate picks the right connection. You can check it before saving."
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          <Panel title="1. Address">
            <div className="space-y-4">
              <Field label="Camera address" htmlFor="cam-address">
                <div className="flex gap-2">
                  <input
                    id="cam-address"
                    value={address}
                    onChange={(e) => onAddressChange(e.target.value)}
                    spellCheck={false}
                    autoCapitalize="off"
                    placeholder="http://192.168.1.20:8080/video"
                    className={`${inputClass} font-[var(--font-mono)] text-[13px]`}
                  />
                  <Button onClick={paste} aria-label="Paste from clipboard" icon={<ClipboardPaste className="h-4 w-4" />} className="shrink-0 px-3"><span className="hidden sm:inline">Paste</span></Button>
                  <Button onClick={() => setScanning(true)} aria-label="Scan a QR code" icon={<QrCode className="h-4 w-4" />} className="shrink-0 px-3"><span className="hidden sm:inline">Scan</span></Button>
                </div>
              </Field>

              {detection.valid && detection.family === 'camera' && brandPreset && (
                <Notice level="success" title={`Recognised: ${brandPreset.brand}`}>
                  {detection.summary}
                </Notice>
              )}
              {detection.valid && detection.family !== 'camera' && !existing && address && (
                <Notice level="info">This does not look like a camera address, but you can still save it. Pick the connection type below.</Notice>
              )}
              {blockers.map((r, i) => <Notice key={i} level="error">{r.text}</Notice>)}

              <Field label="Connection type" htmlFor="cam-type" hint={TYPE_OPTIONS.find((t) => t.value === connType)?.hint}>
                <select id="cam-type" value={connType} onChange={(e) => { setTypeTouched(true); setConnType(e.target.value as CameraConnectionType); }} className={inputClass}>
                  {TYPE_OPTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </Field>

              {connType === 'snapshot' && (
                <Field label="Refresh every (seconds)" htmlFor="cam-seconds" hint="Between 1 and 60. Longer is gentler on the camera.">
                  <input id="cam-seconds" type="number" min={1} max={60} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} className={`${inputClass} max-w-[8rem]`} />
                </Field>
              )}

              {needsGateway && (
                <Field label="Gateway address" htmlFor="cam-gateway" hint="The HLS or WebRTC address from go2rtc, MediaMTX or similar. You can add it later; the camera waits until then.">
                  <input id="cam-gateway" value={gateway} onChange={(e) => setGateway(e.target.value)} placeholder="https://gateway.example/api/stream.m3u8?src=door" className={`${inputClass} font-[var(--font-mono)] text-[13px]`} />
                </Field>
              )}
            </div>
          </Panel>

          <Panel title="2. Details">
            <div className="space-y-4">
              <Field label="Name" htmlFor="cam-name">
                <input id="cam-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Front door" className={inputClass} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Username" htmlFor="cam-user" hint="Only if the camera asks for one and it is not in the address.">
                  <input id="cam-user" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" className={inputClass} />
                </Field>
                <Field label="Password" htmlFor="cam-pass" hint="Kept encrypted if you turned on the vault in Settings, otherwise for this session only.">
                  <input id="cam-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder={existing?.hasEncryptedSecret ? 'Saved. Leave blank to keep it.' : ''} className={inputClass} />
                </Field>
              </div>
              <Field label="Notes" htmlFor="cam-notes">
                <input id="cam-notes" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" className={inputClass} />
              </Field>
            </div>
          </Panel>

          <Panel title="3. Check it" description="Optional, but it catches most problems before you save.">
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {/^https?:/i.test(detection.url || address) || (needsGateway && gateway.trim()) ? (
                  <Button onClick={() => void runCheck()} disabled={probing}>{probing ? 'Checking…' : 'Check connection'}</Button>
                ) : (
                  <p className="text-sm text-label-2">{needsGateway ? 'Add the gateway address to check it.' : 'Enter an http or https address to check it.'}</p>
                )}
                {isImage && detection.valid && (
                  <Button onClick={() => setPreviewing((p) => !p)}>{previewing ? 'Hide preview' : 'Show preview'}</Button>
                )}
              </div>

              {probe && (
                <div>
                  <Notice
                    level={probe.verdict === 'ok' ? 'success' : probe.verdict === 'cors_blocked' && isImage ? 'info' : 'warning'}
                    title={probe.verdict === 'cors_blocked' && isImage ? 'Reachable. Viewing will work.' : probe.summary}
                  >
                    {probe.verdict === 'cors_blocked' && isImage && 'The camera does not send CORS headers, so the picture can be shown but not recorded.'}
                  </Notice>
                  <div className="mt-3"><Facts rows={probe.steps.map((s) => ({ label: s.label, value: <span className={s.state === 'fail' ? 'text-red-300' : ''}>{s.detail}</span> }))} /></div>
                </div>
              )}

              {previewing && isImage && detection.valid && (
                <div className="relative aspect-video overflow-hidden rounded-md border border-white/[0.07] bg-canvas">
                  <LiveImage src={detection.url} alt="Camera preview" mode={connType === 'snapshot' ? 'snapshot' : 'mjpeg'} refreshSeconds={seconds} className="h-full w-full object-contain" />
                </div>
              )}
            </div>
          </Panel>

          {error && <Notice level="error">{error}</Notice>}

          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="primary">{existing ? 'Save changes' : 'Save camera'}</Button>
            <Button variant="quiet" onClick={() => setSection('cameras')}>Cancel</Button>
          </div>
        </div>

        <aside className="min-w-0" aria-label="Camera guides">
          <Panel title="Camera guides" description="Typical addresses and where to find them.">
            <div className="space-y-1">
              {Array.from(new Map(CAMERA_PRESETS.map((p) => [p.brand, p])).values()).map((p) => (
                <details key={p.id} className="group rounded-md" open={brandPreset?.presetId === p.id}>
                  <summary className="cursor-pointer rounded-md px-2 py-2 text-sm text-label hover:bg-white/5">{p.brand}</summary>
                  <div className="space-y-2 px-2 pb-3 pt-1">
                    <button type="button" onClick={() => onAddressChange(p.example)} className="block max-w-full break-all text-left font-[var(--font-mono)] text-xs text-accent-text hover:underline" title="Use this example">
                      {p.example}
                    </button>
                    <ul className="list-disc space-y-1 pl-4 text-[13px] leading-relaxed text-label-2 marker:text-label-3">
                      {p.steps.map((s, i) => <li key={i}>{s}</li>)}
                    </ul>
                  </div>
                </details>
              ))}
            </div>
          </Panel>
        </aside>
      </div>

      {scanning && <QrScanner onResult={onScan} onClose={() => setScanning(false)} />}
    </form>
  );
};
