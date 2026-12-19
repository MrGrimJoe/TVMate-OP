import { AlertTriangle, CheckCircle2, FolderPlus, Link2, Play, ShieldAlert, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { tokenAdapterRegistry } from '../../adapters/tokenAdapter';
import { useApp } from '../../context/AppContext';
import { extractInvitationToken } from '../../provider/invite';
import { useProvider } from '../../provider/ProviderContext';
import { classifyMediaUrl, getFormatLabel } from '../../media/urlClassifier';
import { DrmFields, drmFormToConfig, EMPTY_DRM_FORM, type DrmFormState } from './DrmFields';
import type { MediaFormat } from '../../types/media';

const MANUAL_FORMAT_OPTIONS: Array<{ value: MediaFormat; label: string }> = [
  { value: 'hls', label: 'HLS Stream (.m3u8)' },
  { value: 'dash', label: 'MPEG-DASH (.mpd)' },
  { value: 'mp4', label: 'MP4 Video' },
  { value: 'webm', label: 'WebM Video / Audio' },
  { value: 'mp3', label: 'MP3 Audio' },
  { value: 'aac', label: 'AAC Audio' },
  { value: 'wav', label: 'WAV Audio' },
  { value: 'webrtc', label: 'WebRTC / WHEP' },
  { value: 'mjpeg', label: 'MJPEG Camera' },
  { value: 'm3u_playlist', label: 'IPTV M3U Playlist (Import)' },
  { value: 'xmltv', label: 'XMLTV EPG Guide (Import)' },
  { value: 'rtsp', label: 'RTSP (Requires Gateway)' },
];

export const UniversalLinkModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { playMedia, saveSource, setSection } = useApp();
  const { openInvitation } = useProvider();
  const [input, setInput] = useState('');
  const [title, setTitle] = useState('');
  const [manualFormat, setManualFormat] = useState<MediaFormat | 'auto'>('auto');
  const [gatewayUrl, setGatewayUrl] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [drmForm, setDrmForm] = useState<DrmFormState>(EMPTY_DRM_FORM);

  const classification = useMemo(() => {
    if (!input.trim()) return null;
    return classifyMediaUrl(input);
  }, [input]);

  const tokenMatch = useMemo(() => {
    if (!input.trim()) return null;
    return tokenAdapterRegistry.findAdapter(input);
  }, [input]);

  const effectiveFormat: MediaFormat =
    manualFormat !== 'auto'
      ? manualFormat
      : classification?.expectedFormat || 'unknown';

  const handleOpenOrPlay = async () => {
    if (!input.trim()) return;

    // A TVmate OP invitation link opens the confirmation sheet; it is never redeemed here.
    if (extractInvitationToken(input)) {
      const res = openInvitation(input);
      if (res.ok) onClose();
      else setStatusMsg(res.message ?? 'Invalid invitation link.');
      return;
    }

    if (tokenMatch) {
      const res = await tokenAdapterRegistry.resolveInput(input);
      if (res.resolution?.resolvedUrl) {
        onClose();
        playMedia({
          id: `tok_${Date.now()}`,
          kind: 'direct',
          sourceId: 'direct_link',
          title: res.resolution.metadata?.title || title.trim() || 'Token Media',
          streamUrl: res.resolution.resolvedUrl,
          formatHint: res.resolution.formatHint || 'unknown',
          isLive: Boolean(res.resolution.metadata?.isLive),
          drm: res.resolution.playbackConfig?.drm,
        });
        return;
      }
      setStatusMsg(res.message);
      return;
    }

    if (!classification?.isValid) {
      setStatusMsg(classification?.validationError || 'Enter a valid URL.');
      return;
    }

    if (effectiveFormat === 'm3u_playlist' || effectiveFormat === 'xmltv') {
      const res = await saveSource({
        id: `src_link_${Date.now()}`,
        name: title.trim() || (effectiveFormat === 'm3u_playlist' ? 'Imported M3U Playlist' : 'Imported XMLTV Guide'),
        type: effectiveFormat === 'm3u_playlist' ? 'm3u' : 'xmltv',
        enabled: true,
        isDefault: false,
        profileIds: ['profile_default'],
        url: classification.sanitizedUrl,
        status: { state: 'idle' },
      });
      setStatusMsg(res.message);
      if (res.ok) {
        onClose();
        setSection(effectiveFormat === 'm3u_playlist' ? 'live' : 'sources');
      }
      return;
    }

    const drmResult = drmFormToConfig(drmForm);
    if (drmResult.errors.length > 0) {
      setStatusMsg(drmResult.errors[0]);
      return;
    }
    if (drmResult.drm && effectiveFormat !== 'hls' && effectiveFormat !== 'dash') {
      setStatusMsg('DRM works with HLS (.m3u8) or MPEG-DASH (.mpd) streams. Pick one of those formats or choose "None".');
      return;
    }

    onClose();
    playMedia({
      id: `direct_${Date.now()}`,
      kind: effectiveFormat === 'mjpeg' || effectiveFormat === 'webrtc' ? 'camera' : 'direct',
      sourceId: 'direct_link',
      title: title.trim() || getFormatLabel(effectiveFormat),
      subtitle: 'Direct Link',
      streamUrl: classification.sanitizedUrl,
      formatHint: effectiveFormat,
      gatewayUrl: gatewayUrl.trim() || undefined,
      drm: drmResult.drm,
      isLive: effectiveFormat === 'hls' || effectiveFormat === 'webrtc' || effectiveFormat === 'mjpeg' || effectiveFormat === 'rtsp',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Open media link"
        className="max-h-[90dvh] w-full max-w-xl space-y-4 overflow-y-auto rounded-xl border border-white/10 bg-surface p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-accent-text" />
            <h2 className="text-base font-semibold text-label">
              Open Media Link / Classify URL
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-label-2 hover:bg-white/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-label-2">
              Stream URL, Playlist Link, Camera Feed, or Future Token
            </label>
            <input
              type="text"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                setStatusMsg('');
              }}
              placeholder="https://.../stream.m3u8, .mpd, .mp4, .mp3, playlist.m3u, or rtsp://..."
              autoFocus
              className="h-11 w-full rounded-lg border border-white/10 bg-canvas px-3 font-[var(--font-mono)] text-xs text-label placeholder:text-label-3 focus:border-accent-text focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-label-2">
              Custom Title (Optional)
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Display name in player"
              className="h-10 w-full rounded-lg border border-white/10 bg-canvas px-3 text-sm text-label"
            />
          </div>

          {/* Real-time Classification Card */}
          {classification && (
            <div className="rounded-lg border border-white/[0.08] bg-inset p-3.5 space-y-2 text-xs">
              {!classification.isValid ? (
                <div className="flex items-start gap-2 text-red-400">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{classification.validationError}</span>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-label">
                      {classification.requiresGateway ? (
                        <AlertTriangle className="h-4 w-4 text-amber-400" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      )}
                      {getFormatLabel(effectiveFormat)}
                    </span>
                    <span className="text-label-2">
                      Source Type: <strong className="text-label uppercase">{classification.likelySourceType}</strong>
                    </span>
                  </div>

                  <p className="leading-relaxed text-label-2">{classification.explanation}</p>

                  {classification.compatibilityNotes.length > 0 && (
                    <ul className="space-y-1 border-t border-white/[0.06] pt-2 text-[11px] text-label-2">
                      {classification.compatibilityNotes.map((n, i) => (
                        <li key={i}>· {n}</li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}

          {/* Manual Format Selector (Especially for unknown or ambiguous URLs) */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-label-2">
                Format / Adapter Override
              </label>
              <select
                value={manualFormat}
                onChange={(e) => setManualFormat(e.target.value as MediaFormat | 'auto')}
                className="h-10 w-full rounded-lg border border-white/10 bg-canvas px-3 text-xs text-label"
              >
                <option value="auto">
                  Auto-detect ({classification ? getFormatLabel(classification.expectedFormat) : 'None'})
                </option>
                {MANUAL_FORMAT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {effectiveFormat === 'rtsp' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-label-2">
                  Optional Gateway URL (HLS/WebRTC)
                </label>
                <input
                  type="text"
                  value={gatewayUrl}
                  onChange={(e) => setGatewayUrl(e.target.value)}
                  placeholder="https://gateway.local/stream.m3u8"
                  className="h-10 w-full rounded-lg border border-white/10 bg-canvas px-3 text-xs text-label"
                />
              </div>
            )}
          </div>
        </div>

        {(effectiveFormat === 'hls' || effectiveFormat === 'dash') && (
          <DrmFields value={drmForm} onChange={setDrmForm} />
        )}

        {statusMsg && (
          <p className="text-xs text-amber-300" role="alert">
            {statusMsg}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-label-2 hover:text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!input.trim() || (classification ? !classification.isValid && !tokenMatch : false)}
            onClick={() => void handleOpenOrPlay()}
            className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white hover:bg-accent-pressed disabled:opacity-40"
          >
            {effectiveFormat === 'm3u_playlist' || effectiveFormat === 'xmltv' ? (
              <>
                <FolderPlus className="h-4 w-4" />
                <span>Import Source</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" />
                <span>Open in Player</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
