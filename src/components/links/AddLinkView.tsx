import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { tokenAdapterRegistry } from '../../adapters/tokenAdapter';
import { useApp } from '../../context/AppContext';
import { actionForFormat, detectLink, isLiveFormat } from '../../links/detect';
import { entriesToM3u, parsePlaylist } from '../../links/playlists';
import type { LinkDetection } from '../../links/types';
import { getFormatLabel } from '../../media/urlClassifier';
import { explainFetchError, secureVariant } from '../../net/diagnose';
import { firstUrlIn, setCameraDraft, setLinkDraft, takeLinkDraft } from '../../nav/drafts';
import { useProvider } from '../../provider/ProviderContext';
import type { CameraConnectionType, MediaFormat } from '../../types/media';
import { DrmFields, drmFormToConfig, EMPTY_DRM_FORM, type DrmFormState } from '../sources/DrmFields';
import { QrScanner } from '../ui/QrScanner';
import { Button, Field, Notice, PageHeader, inputClass } from '../ui/primitives';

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
  const title = '';
  const [override, setOverride] = useState<MediaFormat | 'auto'>('auto');
  const [gateway, setGateway] = useState('');
  const [drm, setDrm] = useState<DrmFormState>(EMPTY_DRM_FORM);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ level: 'error' | 'success'; text: string } | null>(null);

  const detection = useMemo(() => detectLink(input), [input]);
  const format: MediaFormat = override === 'auto' ? detection.format : override;
  const action = override === 'auto' ? detection.action : actionForFormat(override);
  const blockers = detection.requirements.filter((r) => r.level === 'blocker');
  const gatewayBlockers = action === 'needs_gateway' || detection.camera?.transport === 'cloud';
  const needsGatewayAddress = action === 'needs_gateway' && detection.camera?.transport !== 'cloud';
  const httpsTwin = detection.valid ? secureVariant(detection.url) : undefined;
  const mixedBlocked = blockers.some((b) => /https/.test(b.text)) && !needsGatewayAddress;

  useEffect(() => {
    setMessage(null);
  }, [input]);

  const onScan = useCallback((text: string) => {
    setScanning(false);
    setInput(firstUrlIn(text));
  }, []);

  const canSubmit = (() => {
    if (!input.trim() || busy) return false;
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
          const fallbackName = name || new URL(detection.url).hostname;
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
    <div className="mx-auto max-w-xl space-y-6 p-4 pb-10 lg:p-6">
      <PageHeader title="Add a link" />

      <div>
        <div className="min-w-0 space-y-5">
            <Field label="Address" htmlFor="link-input">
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
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && canSubmit && void submit()}
                  placeholder="https://…, rtsp://…, 192.168.1.20:8080/video"
                  className={`${inputClass} font-[var(--font-mono)] text-[13px]`}
                  aria-describedby={detection.error ? 'link-error' : undefined}
                />
                
                <Button onClick={() => setScanning(true)} aria-label="Scan a QR code" className="shrink-0 px-3">
                  Scan QR
                </Button>
              </div>
              {detection.error && !empty && (
                <p id="link-error" role="alert" className="mt-2 text-sm text-red-300">{detection.error}</p>
              )}
            </Field>

          {detection.valid && (
            <>
              <p className="text-sm font-medium text-label">{override === 'auto' ? detection.title : getFormatLabel(format)}</p>

              {detection.requirements.some((r) => r.level !== 'info') && (
                <div className="space-y-2" aria-label="Things to know">
                  {detection.requirements.filter((r) => r.level !== 'info').map((r, i) => (
                    <Notice key={i} level={r.level === 'blocker' ? 'error' : 'warning'}>{r.text}</Notice>
                  ))}
                  {mixedBlocked && httpsTwin && (
                    <Button variant="secondary" onClick={() => setInput(httpsTwin)}>
                      Use the https address instead
                    </Button>
                  )}
                </div>
              )}

              {(gatewayBlockers || showDrm || detection.format === 'unknown' || action === 'choose') && (
                  <div className="space-y-4">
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

                    {(detection.format === 'unknown' || action === 'choose' || override !== 'auto') && (
                    <div>
                      <div>
                        <label htmlFor="link-format" className="sr-only">Format</label>
                        <select id="link-format" value={override} onChange={(e) => setOverride(e.target.value as MediaFormat | 'auto')} className={inputClass}>
                          <option value="auto">Detect automatically</option>
                          {FORMAT_CHOICES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                        </select>
                      </div>
                    </div>
                    )}
                  </div>
              )}
            </>
          )}

          {message && <Notice level={message.level}>{message.text}</Notice>}

          {!empty && (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" disabled={!canSubmit} onClick={() => void submit()}>
                {busy ? 'Working…' : ACTION_LABEL[action]}
              </Button>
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

        </div>

      </div>

      {scanning && <QrScanner onResult={onScan} onClose={() => setScanning(false)} />}
    </div>
  );
};
