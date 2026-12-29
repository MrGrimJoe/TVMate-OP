import { nativePeek } from '../../platform/host';
import { sniffFormat } from '../../platform/sniff';
import { AlertTriangle, Check, ClipboardPaste, QrCode, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { tokenAdapterRegistry } from '../../adapters/tokenAdapter';
import { useApp } from '../../context/AppContext';
import { readAccount } from '../../links/account';
import { actionForFormat, detectLink, isLiveFormat } from '../../links/detect';
import { entriesToM3u, parsePlaylist } from '../../links/playlists';
import type { LinkDetection } from '../../links/types';
import { getFormatLabel } from '../../media/urlClassifier';
import { explainFetchError, probeUrl, secureVariant, type ProbeResult } from '../../net/diagnose';
import { firstUrlIn, setCameraDraft, setLinkDraft, takeLinkDraft } from '../../nav/drafts';
import { useProvider } from '../../provider/ProviderContext';
import type { CameraConnectionType, MediaFormat } from '../../types/media';
import { DrmFields, drmFormToConfig, EMPTY_DRM_FORM, type DrmFormState } from '../sources/DrmFields';
import { QrScanner } from '../ui/QrScanner';
import { Button, Facts, Field, Notice, PageHeader, Panel, StateDot, inputClass } from '../ui/primitives';

const FORMAT_CHOICES: Array<{ value: MediaFormat; label: string }> = [
  { value: 'hls', label: 'HLS stream (.m3u8)' },
  { value: 'dash', label: 'MPEG-DASH (.mpd)' },
  { value: 'mp4', label: 'MP4 video' },
  { value: 'webm', label: 'WebM video' },
  { value: 'mkv', label: 'Matroska video (.mkv)' },
  { value: 'mpegts', label: 'MPEG-TS (.ts)' },
  { value: 'flv', label: 'FLV video' },
  { value: 'mp3', label: 'MP3 audio' },
  { value: 'aac', label: 'AAC audio' },
  { value: 'opus', label: 'Opus audio' },
  { value: 'flac', label: 'FLAC audio' },
  { value: 'webrtc', label: 'WebRTC (WHEP)' },
  { value: 'mjpeg', label: 'MJPEG camera' },
  { value: 'snapshot', label: 'Snapshot camera' },
  { value: 'm3u_playlist', label: 'M3U playlist' },
  { value: 'xmltv', label: 'XMLTV guide' },
];


function cameraTypeFor(format: MediaFormat): CameraConnectionType {
  if (format === 'mjpeg') return 'mjpeg';
  if (format === 'snapshot') return 'snapshot';
  if (format === 'webrtc') return 'webrtc';
  if (format === 'mpegts') return 'mpegts';
  if (format === 'hls') return 'hls';
  return 'rtsp_gateway';
}

const ACTION_LABEL: Record<LinkDetection['action'], string> = {
  play: 'Play',
  add_camera: 'Save as camera',
  embed: 'Play',
  import_playlist: 'Import playlist',
  import_guide: 'Import guide',
  add_provider: 'Continue to Sources',
  open_invitation: 'Review invitation',
  open_token: 'Play',
  needs_gateway: 'Play through gateway',
  choose: 'Play',
};

export const AddLinkView: React.FC = () => {
  const { playMedia, saveSource, setSection } = useApp();
  const { openInvitation } = useProvider();

  const [input, setInput] = useState(() => takeLinkDraft());
  const [title, setTitle] = useState('');
  const [override, setOverride] = useState<MediaFormat | 'auto'>('auto');
  const [gateway, setGateway] = useState('');
  const [drm, setDrm] = useState<DrmFormState>(EMPTY_DRM_FORM);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ level: 'error' | 'success'; text: string } | null>(null);
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [probing, setProbing] = useState(false);

  const detection = useMemo(() => detectLink(input), [input]);
  const [pasted, setPasted] = useState('');
  const account = useMemo(() => readAccount(pasted || input), [pasted, input]);

  /** A provider message is many lines: keep all of it, show only the address. */
  const take = (text: string) => {
    const found = readAccount(text);
    setPasted(found ? text : '');
    setInput(found ? found.url : firstUrlIn(text));
  };
  const format: MediaFormat = override === 'auto' ? detection.format : override;
  const action = override === 'auto' ? detection.action : actionForFormat(override);
  // An address that says nothing about itself is identified by what the server actually sends.
  useEffect(() => {
    setOverride('auto');
    if (detection.format !== 'unknown' || detection.family === 'provider' || !detection.valid || !/^https?:/i.test(detection.url)) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      void nativePeek(detection.url)
        .then((head) => {
          const found = head && sniffFormat(head);
          if (!stale && found) setOverride(found);
        })
        .catch(() => undefined);
    }, 600);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [detection.url, detection.format, detection.valid, detection.family]);
  const blockers = detection.requirements.filter((r) => r.level === 'blocker');
  const gatewayBlockers = action === 'needs_gateway' || detection.camera?.transport === 'cloud';
  const needsGatewayAddress = action === 'needs_gateway' && detection.camera?.transport !== 'cloud';
  const httpsTwin = detection.valid ? secureVariant(detection.url) : undefined;
  const mixedBlocked = blockers.some((b) => /https/.test(b.text)) && !needsGatewayAddress;

  useEffect(() => {
    setMessage(null);
    setProbe(null);
  }, [input]);

  const onScan = useCallback((text: string) => {
    setScanning(false);
    take(text);
  }, []);

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) take(text);
    } catch {
      setMessage({ level: 'error', text: 'The browser did not allow reading the clipboard. Paste into the field with Ctrl+V or long-press.' });
    }
  };

  const check = async () => {
    setProbing(true);
    setProbe(await probeUrl(detection.url));
    setProbing(false);
  };

  const canSubmit = (() => {
    if (!input.trim() || busy) return false;
    if (account) return true;
    if (detection.family === 'invitation' || detection.family === 'token') return true;
    if (!detection.valid) return false;
    if (action === 'choose') return false;
    if (detection.camera?.transport === 'cloud') return false;
    if (needsGatewayAddress && !gateway.trim()) return false;
    if (mixedBlocked && !gateway.trim()) return false;
    return true;
  })();

  const submit = async () => {
    setMessage(null);
    setBusy(true);
    try {
      if (account) {
        const res = await saveSource(
          {
            id: `src_link_${Date.now()}`, name: title.trim() || new URL(account.url).hostname, type: account.type,
            enabled: true, isDefault: false, profileIds: ['profile_default'], url: account.url,
            username: account.type === 'xtream' ? account.username : undefined,
            macAddress: account.type === 'stalker' ? account.mac : undefined,
            status: { state: 'idle' },
          },
          { plainSecret: account.type === 'xtream' ? account.password : undefined }
        );
        if (res.ok) setSection('live');
        else setMessage({ level: 'error', text: res.message });
        return;
      }
      if (detection.family === 'invitation') {
        const res = openInvitation(input);
        if (!res.ok) setMessage({ level: 'error', text: res.message ?? 'This invitation link is not valid.' });
        return;
      }
      if (detection.family === 'token') {
        const res = await tokenAdapterRegistry.resolveInput(input);
        if (res.resolution?.resolvedUrl) {
          playMedia({
            id: `tok_${Date.now()}`, kind: 'direct', sourceId: 'direct_link',
            title: res.resolution.metadata?.title || title.trim() || 'Token media',
            streamUrl: res.resolution.resolvedUrl, formatHint: res.resolution.formatHint || 'unknown',
            isLive: Boolean(res.resolution.metadata?.isLive), drm: res.resolution.playbackConfig?.drm,
          });
        } else setMessage({ level: 'error', text: res.message });
        return;
      }

      const name = title.trim();
      switch (action) {
        case 'embed': {
          if (!detection.embed) return;
          playMedia({
            id: `embed_${Date.now()}`, kind: 'direct', sourceId: 'direct_link', title: name || detection.title,
            subtitle: detection.engine, streamUrl: detection.embed.embedUrl, formatHint: 'embed', isLive: Boolean(detection.embed.isLive),
          });
          return;
        }
        case 'add_provider': {
          setLinkDraft(detection.url);
          setSection('sources');
          return;
        }
        case 'add_camera': {
          setCameraDraft({
            address: detection.url, name: name || detection.camera?.brand, connectionType: cameraTypeFor(format),
            gatewayUrl: gateway.trim() || undefined, brand: detection.camera?.brand, presetId: detection.camera?.presetId,
          });
          setSection('camera-setup');
          return;
        }
        case 'import_guide': {
          const res = await saveSource({
            id: `src_link_${Date.now()}`, name: name || 'Imported XMLTV guide', type: 'xmltv', enabled: true, isDefault: false,
            profileIds: ['profile_default'], url: detection.url, status: { state: 'idle' },
          });
          if (res.ok) setSection('sources');
          else setMessage({ level: 'error', text: res.message });
          return;
        }
        case 'import_playlist': {
          const fallbackName = name || 'Imported playlist';
          if (format === 'm3u_playlist') {
            const res = await saveSource({
              id: `src_link_${Date.now()}`, name: fallbackName, type: 'm3u', enabled: true, isDefault: false,
              profileIds: ['profile_default'], url: detection.url, status: { state: 'idle' },
            });
            if (res.ok) setSection('live');
            else setMessage({ level: 'error', text: res.message });
            return;
          }
          // PLS, XSPF and ASX are converted to M3U here so the normal playlist import can take them.
          let text: string;
          try {
            const r = await fetch(detection.url, { signal: AbortSignal.timeout(20_000) });
            if (!r.ok) throw new Error(`The server answered with HTTP ${r.status}.`);
            text = await r.text();
          } catch (err) {
            setMessage({ level: 'error', text: explainFetchError(err, detection.url, 'The playlist').message });
            return;
          }
          const kind = format === 'pls_playlist' ? 'pls' : format === 'xspf_playlist' ? 'xspf' : 'asx';
          const entries = parsePlaylist(kind, text);
          if (entries.length === 0) {
            setMessage({ level: 'error', text: 'No playable entries were found in this playlist.' });
            return;
          }
          const res = await saveSource(
            { id: `src_link_${Date.now()}`, name: fallbackName, type: 'm3u', enabled: true, isDefault: false, profileIds: ['profile_default'], status: { state: 'idle' } },
            { rawPlaylistText: entriesToM3u(entries, fallbackName) }
          );
          if (res.ok) setSection('live');
          else setMessage({ level: 'error', text: res.message });
          return;
        }
        default: {
          const drmResult = drmFormToConfig(drm);
          if (drmResult.errors.length) return void setMessage({ level: 'error', text: drmResult.errors[0] });
          if (drmResult.drm && format !== 'hls' && format !== 'dash') {
            return void setMessage({ level: 'error', text: 'DRM works with HLS (.m3u8) or MPEG-DASH (.mpd) streams.' });
          }
          const isCamera = format === 'mjpeg' || format === 'webrtc' || format === 'snapshot';
          playMedia({
            id: `direct_${Date.now()}`, kind: isCamera ? 'camera' : 'direct', sourceId: 'direct_link',
            title: name || detection.camera?.brand || getFormatLabel(format), subtitle: 'Direct link',
            streamUrl: detection.url, formatHint: format, gatewayUrl: gateway.trim() || undefined,
            drm: drmResult.drm, isLive: isLiveFormat(format),
          });
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const showDrm = (format === 'hls' || format === 'dash') && action === 'play';
  const empty = !input.trim();

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 pb-10 lg:p-6">
      <PageHeader
        title="Add a link"
        description="Paste an address from a camera app, a stream, a playlist or a video site. TVmate works out what it is and what it can do with it before anything is saved or played."
      />

      <div>
        <div className="min-w-0 space-y-5">
          <Panel>
            <Field label="Address" htmlFor="link-input" hint="Camera apps often show an address with no http:// in front. That works here too.">
              <div className="flex gap-2">
                <input
                  id="link-input"
                  type="text"
                  inputMode="url"
                  autoFocus
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  value={input}
                  onChange={(e) => {
                    setPasted('');
                    setInput(e.target.value);
                  }}
                  onPaste={(e) => {
                    e.preventDefault();
                    take(e.clipboardData.getData('text'));
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && canSubmit && void submit()}
                  placeholder="https://…, rtsp://…, 192.168.1.20:8080/video"
                  className={`${inputClass} font-[var(--font-mono)] text-[13px]`}
                  aria-describedby={detection.error ? 'link-error' : undefined}
                />
                <Button onClick={paste} aria-label="Paste from clipboard" icon={<ClipboardPaste className="h-4 w-4" />} className="shrink-0 px-3">
                  <span className="hidden sm:inline">Paste</span>
                </Button>
                <Button onClick={() => setScanning(true)} aria-label="Scan a QR code" icon={<QrCode className="h-4 w-4" />} className="shrink-0 px-3">
                  <span className="hidden sm:inline">Scan</span>
                </Button>
              </div>
              {detection.error && !empty && (
                <p id="link-error" role="alert" className="mt-2 text-sm text-red-300">{detection.error}</p>
              )}
            </Field>
          </Panel>

          {detection.valid && (
            <>
              <Panel title="What this is">
                <Facts
                  rows={[
                    { label: 'Type', value: <span>{override === 'auto' ? detection.title : getFormatLabel(format)}{override === 'auto' && detection.confidence !== 'high' && <span className="ml-2 text-xs text-label-2">(best guess)</span>}</span> },
                    { label: 'What happens', value: override === 'auto' ? detection.summary : 'Opens using the format you chose.' },
                    ...(detection.engine && override === 'auto' ? [{ label: 'Plays with', value: detection.engine }] : []),
                    {
                      label: 'Recording',
                      value: (
                        <span className="inline-flex items-start gap-2">
                          <span className="mt-1.5"><StateDot tone={detection.recordable === 'yes' ? 'good' : detection.recordable === 'maybe' ? 'warn' : 'idle'} /></span>
                          <span>{detection.recordable === 'yes' ? 'Can be recorded' : detection.recordable === 'maybe' ? 'Might be recordable' : 'Cannot be recorded'}. <span className="text-label-2">{detection.recordableReason}</span></span>
                        </span>
                      ),
                    },
                    ...(detection.rewrite ? [{ label: 'Address changed', value: <span className="text-label-2">{detection.rewrite.reason}</span> }] : []),
                  ]}
                />
              </Panel>

              {detection.requirements.length > 0 && (
                <div className="space-y-2" aria-label="Things to know">
                  {detection.requirements.map((r, i) => (
                    <Notice key={i} level={r.level === 'blocker' ? 'error' : r.level === 'warning' ? 'warning' : 'info'}>{r.text}</Notice>
                  ))}
                  {mixedBlocked && httpsTwin && (
                    <Button variant="secondary" onClick={() => setInput(httpsTwin)} icon={<Check className="h-4 w-4" />}>
                      Use the https address instead
                    </Button>
                  )}
                </div>
              )}

              {detection.camera && detection.camera.steps.length > 0 && (
                <Panel title={`Getting this address from ${detection.camera.brand}`}>
                  <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-label-2 marker:text-label-3">
                    {detection.camera.steps.map((s, i) => <li key={i}>{s}</li>)}
                  </ol>
                </Panel>
              )}

              {action !== 'open_invitation' && action !== 'open_token' && detection.camera?.transport !== 'cloud' && (
                <Panel title="Options">
                  <div className="space-y-4">
                    <Field label="Name" htmlFor="link-name" hint="Optional. Shown in the player and in your lists.">
                      <input id="link-name" value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} placeholder={detection.camera?.brand ?? detection.title} />
                    </Field>

                    {gatewayBlockers && (
                      <Field
                        label="Gateway address"
                        htmlFor="link-gateway"
                        hint="The HLS (.m3u8) or WebRTC address your gateway gives this camera, for example http://host:1984/api/stream.m3u8?src=door"
                      >
                        <input id="link-gateway" value={gateway} onChange={(e) => setGateway(e.target.value)} className={`${inputClass} font-[var(--font-mono)] text-[13px]`} placeholder="https://gateway.example/api/stream.m3u8?src=door" />
                      </Field>
                    )}

                    {showDrm && (
                      <details className="rounded-md border border-white/[0.07]">
                        <summary className="cursor-pointer px-3 py-2.5 text-sm text-label-2 hover:text-label">Protected stream (DRM)</summary>
                        <div className="border-t border-white/[0.07] p-3"><DrmFields value={drm} onChange={setDrm} /></div>
                      </details>
                    )}

                    <details className="rounded-md border border-white/[0.07]" open={detection.format === 'unknown' || override !== 'auto'}>
                      <summary className="cursor-pointer px-3 py-2.5 text-sm text-label-2 hover:text-label">Not right? Choose the format yourself</summary>
                      <div className="border-t border-white/[0.07] p-3">
                        <label htmlFor="link-format" className="sr-only">Format</label>
                        <select id="link-format" value={override} onChange={(e) => setOverride(e.target.value as MediaFormat | 'auto')} className={inputClass}>
                          <option value="auto">Detect automatically</option>
                          {FORMAT_CHOICES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                        </select>
                      </div>
                    </details>
                  </div>
                </Panel>
              )}
            </>
          )}

          {message && <Notice level={message.level}>{message.text}</Notice>}

          {!empty && (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" disabled={!canSubmit} onClick={() => void submit()}>
                {busy ? 'Working…' : account ? 'Sign in and load' : ACTION_LABEL[action]}
              </Button>
              {detection.valid && /^https?:/i.test(detection.url) && (
                <Button onClick={() => void check()} disabled={probing}>{probing ? 'Checking…' : 'Check connection'}</Button>
              )}
              {action === 'add_camera' && (
                <Button
                  variant="quiet"
                  disabled={mixedBlocked}
                  onClick={() => playMedia({ id: `cam_${Date.now()}`, kind: 'camera', sourceId: 'direct_link', title: title.trim() || detection.camera?.brand || 'Camera', streamUrl: detection.url, formatHint: format, gatewayUrl: gateway.trim() || undefined, isLive: true })}
                >
                  Just watch it once
                </Button>
              )}
              {!canSubmit && detection.valid && (
                <p className="text-sm text-label-2">
                  {detection.camera?.transport === 'cloud'
                    ? 'This kind of link cannot be opened directly. See the advice above.'
                    : needsGatewayAddress && !gateway.trim()
                      ? 'Add the gateway address above to continue.'
                      : mixedBlocked
                        ? 'Switch to an https address to continue.'
                        : action === 'choose'
                          ? 'Choose a format above to continue.'
                          : ''}
                </p>
              )}
            </div>
          )}

          {probe && (
            <Panel title="Connection check" description={probe.summary}>
              <ul className="space-y-2.5">
                {probe.steps.map((s) => (
                  <li key={s.id} className="flex gap-3 text-sm">
                    <span className="mt-0.5 shrink-0" aria-hidden="true">
                      {s.state === 'pass' ? <Check className="h-4 w-4 text-emerald-300" /> : s.state === 'fail' ? <X className="h-4 w-4 text-red-300" /> : <AlertTriangle className="h-4 w-4 text-label-3" />}
                    </span>
                    <span className="min-w-0"><span className="font-medium text-label">{s.label}</span><span className="sr-only">{s.state === 'pass' ? ' passed. ' : ' failed. '}</span> <span className="text-label-2">{s.detail}</span></span>
                  </li>
                ))}
              </ul>
              {probe.secureAlternative?.works && (
                <Button className="mt-3" onClick={() => setInput(probe.secureAlternative!.url)}>Use {new URL(probe.secureAlternative.url).protocol}// address</Button>
              )}
            </Panel>
          )}
        </div>

      </div>

      {scanning && <QrScanner onResult={onScan} onClose={() => setScanning(false)} />}
    </div>
  );
};
