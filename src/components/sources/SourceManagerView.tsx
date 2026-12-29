import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  FileUp,
  FolderPlus,
  KeyRound,
  Link2,
  Loader2,
  Power,
  RefreshCw,
  Star,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { takeLinkDraft, takeSourceDraft } from '../../nav/drafts';
import { classifyMediaUrl } from '../../media/urlClassifier';
import { detectLink } from '../../links/detect';
import { tokenAdapterRegistry } from '../../adapters/tokenAdapter';
import { useApp } from '../../context/AppContext';
import { redactUrl, sanitizeUrl } from '../../security/cryptoVault';
import type { MediaSource, SourceType } from '../../types/media';

export const SourceManagerView: React.FC = () => {
  const {
    sources,
    profiles,
    saveSource,
    deleteSource,
    toggleSourceEnabled,
    setDefaultSource,
    syncSource,
    testSource,
    setSection,
    settings,
  } = useApp();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<MediaSource | null>(null);
  const [sourceType, setSourceType] = useState<SourceType>('m3u');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [macAddress, setMacAddress] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [serial, setSerial] = useState('');
  const [xmltvUrl, setXmltvUrl] = useState('');
  const [selectedProfileIds, setSelectedProfileIds] = useState<string[]>(['profile_default']);
  const [isDefault, setIsDefault] = useState(false);
  const [rawFileText, setRawFileText] = useState('');
  const [rawFileName, setRawFileName] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [busySourceId, setBusySourceId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const registeredTokenAdapters = tokenAdapterRegistry.listAdapters();

  const openEditor = (src?: MediaSource) => {
    setFormError('');
    setRawFileText('');
    setRawFileName('');
    if (src) {
      setEditingSource(src);
      setSourceType(src.type);
      setName(src.name);
      setUrl(src.url || '');
      setUsername(src.username || '');
      setPassword('');
      setMacAddress(src.macAddress || '');
      setDeviceId(src.stalkerDeviceId || '');
      setSerial(src.stalkerSerial || '');
      setXmltvUrl(src.xmltvUrl || '');
      setSelectedProfileIds(
        src.profileIds.length > 0 ? src.profileIds : ['profile_default']
      );
      setIsDefault(src.isDefault);
    } else {
      setEditingSource(null);
      setSourceType('m3u');
      setName('');
      setUrl('');
      setUsername('');
      setPassword('');
      setMacAddress('');
      setDeviceId('');
      setSerial('');
      setXmltvUrl('');
      setSelectedProfileIds([settings.activeProfileId || 'profile_default']);
      setIsDefault(sources.length === 0);
    }
    setModalOpen(true);
  };

  // A provider address sent over from Add link opens the form with what could be read from it filled in.
  useEffect(() => {
    const draft = takeLinkDraft();
    const kind = takeSourceDraft();
    if (!draft && !kind) return;
    openEditor();
    if (kind) setSourceType(kind);
    if (!draft) return;
    const c = classifyMediaUrl(draft);
    if (!c.isValid) return;
    try {
      const u = new URL(c.sanitizedUrl);
      const type: SourceType =
        c.likelySourceType === 'stalker' ? 'stalker'
        : c.likelySourceType === 'xtream' || detectLink(draft).family === 'provider' ? 'xtream'
        : 'm3u';
      setSourceType(type);
      const base = u.origin + u.pathname.replace(/\/(player_api|get|xmltv)\.php$/i, '').replace(/\/+$/, '');
      setUrl(type === 'm3u' ? c.sanitizedUrl : base);
      setUsername(u.searchParams.get('username') ?? '');
      setPassword(u.searchParams.get('password') ?? '');
      setName(u.hostname);
    } catch {
      // Leave the form as it is.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setFormError('File exceeds 25 MB limit.');
      return;
    }
    const text = await file.text();
    setRawFileText(text);
    setRawFileName(file.name);
    if (!name.trim()) {
      setName(file.name.replace(/\.(m3u8?|xml)$/i, ''));
    }
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!name.trim()) {
      setFormError('Source name is required.');
      return;
    }

    if (sourceType === 'xtream') {
      const check = sanitizeUrl(url);
      if (!check.valid) {
        setFormError(check.error || 'Invalid Xtream portal URL.');
        return;
      }
      if (!username.trim() || (!password.trim() && !editingSource?.hasEncryptedSecret)) {
        setFormError('Username and password are required for Xtream Codes.');
        return;
      }
    } else if (sourceType === 'stalker') {
      const check = sanitizeUrl(url);
      if (!check.valid) {
        setFormError(check.error || 'Invalid Stalker portal URL.');
        return;
      }
      if (!/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(macAddress.trim())) {
        setFormError('MAC address must match AA:BB:CC:DD:EE:FF format.');
        return;
      }
    } else if (sourceType === 'm3u' || sourceType === 'xmltv') {
      if (!rawFileText && !url.trim()) {
        setFormError('Provide either a remote URL or upload a local file.');
        return;
      }
      if (url.trim()) {
        const check = sanitizeUrl(url);
        if (!check.valid) {
          setFormError(check.error || 'Invalid URL.');
          return;
        }
      }
      if (xmltvUrl.trim()) {
        const epgCheck = sanitizeUrl(xmltvUrl);
        if (!epgCheck.valid) {
          setFormError(`XMLTV URL invalid: ${epgCheck.error}`);
          return;
        }
      }
    }

    setSaving(true);
    const source: MediaSource = {
      id: editingSource?.id || `src_${Date.now()}`,
      name: name.trim(),
      type: sourceType,
      enabled: editingSource?.enabled ?? true,
      isDefault,
      profileIds: selectedProfileIds,
      url: url.trim() || undefined,
      username: username.trim() || undefined,
      macAddress: macAddress.trim() || undefined,
      stalkerDeviceId: sourceType === 'stalker' ? deviceId.trim() || undefined : undefined,
      stalkerSerial: sourceType === 'stalker' ? serial.trim() || undefined : undefined,
      xmltvUrl: xmltvUrl.trim() || undefined,
      hasEncryptedSecret: editingSource?.hasEncryptedSecret,
      secretRefId: editingSource?.secretRefId,
      status: { state: 'idle' },
      lastSyncedAt: editingSource?.lastSyncedAt,
      itemCounts: editingSource?.itemCounts,
    };

    const res = await saveSource(source, {
      plainSecret: password.trim() || undefined,
      rawPlaylistText: sourceType === 'm3u' ? rawFileText : undefined,
      rawXmltvText: sourceType === 'xmltv' ? rawFileText : undefined,
      syncAfterSave: true,
    });

    setSaving(false);
    setActionFeedback(res.message);
    setModalOpen(false);
  };

  const handleTest = async (id: string) => {
    setBusySourceId(id);
    const res = await testSource(id);
    setActionFeedback(res.message);
    setBusySourceId(null);
  };

  const handleSync = async (id: string) => {
    setBusySourceId(id);
    const res = await syncSource(id);
    setActionFeedback(res.message);
    setBusySourceId(null);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 lg:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-label">Source Manager</h1>
          <p className="mt-0.5 text-xs text-label-2">
            Manage independent IPTV portals, M3U playlists, XMLTV guides, and direct stream adapters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSection('add')}
            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-surface px-3.5 py-2 text-xs font-medium text-label hover:bg-elevated"
          >
            <Link2 className="h-3.5 w-3.5 text-accent-text" />
            <span>Open / Classify URL</span>
          </button>

          <button
            type="button"
            onClick={() => openEditor()}
            className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white hover:bg-accent-pressed"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Add Source</span>
          </button>
        </div>
      </div>

      {actionFeedback && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-surface px-4 py-2.5 text-xs text-label">
          <span>{actionFeedback}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-label-2 hover:text-white"
            aria-label="Dismiss message"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Source Cards */}
      <div className="space-y-3">
        {sources.map((src) => {
          const isBusy = busySourceId === src.id;
          return (
            <div
              key={src.id}
              className={`rounded-xl border p-4 transition-colors ${
                src.enabled
                  ? 'border-white/[0.08] bg-surface'
                  : 'border-white/[0.04] bg-inset opacity-70'
              }`}
            >
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-base font-semibold text-label">{src.name}</span>
                    <span className="text-label-3">·</span>
                    <span className="font-[var(--font-mono)] uppercase text-label-2">
                      {src.type}
                    </span>
                    {src.isDefault && (
                      <>
                        <span className="text-label-3">·</span>
                        <span className="font-medium text-accent-text">Default</span>
                      </>
                    )}
                  </div>

                  {src.url && (
                    <p className="truncate font-[var(--font-mono)] text-[11px] text-label-3">
                      {redactUrl(src.url)}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                    <span
                      className={`inline-flex items-center gap-1.5 ${
                        src.status.state === 'connected'
                          ? 'text-emerald-400'
                          : src.status.state === 'error'
                          ? 'text-red-400'
                          : 'text-label-2'
                      }`}
                    >
                      {src.status.state === 'connected' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : src.status.state === 'error' ? (
                        <AlertCircle className="h-3.5 w-3.5" />
                      ) : (
                        <Wifi className="h-3.5 w-3.5" />
                      )}
                      <span>{src.status.message || 'Configured'}</span>
                    </span>

                    {src.itemCounts && (
                      <span className="font-[var(--font-mono)] text-[11px] text-label-2 tabular-nums">
                        {src.itemCounts.live} Live · {src.itemCounts.vod} Movies ·{' '}
                        {src.itemCounts.series} Series · {src.itemCounts.epg} EPG
                      </span>
                    )}
                  </div>
                </div>

                {/* Source Actions */}
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleTest(src.id)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-elevated px-2.5 text-xs font-medium text-label hover:bg-hover disabled:opacity-50"
                  >
                    {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wifi className="h-3.5 w-3.5" />}
                    <span>Test</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSync(src.id)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-elevated px-2.5 text-xs font-medium text-label hover:bg-hover disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void toggleSourceEnabled(src.id)}
                    title={src.enabled ? 'Disable source' : 'Enable source'}
                    className={`flex h-8 w-8 items-center justify-center rounded-md border border-white/10 ${
                      src.enabled
                        ? 'bg-elevated text-emerald-400 hover:bg-hover'
                        : 'bg-canvas text-label-3 hover:text-white'
                    }`}
                  >
                    <Power className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void setDefaultSource(src.id)}
                    title="Set as default source"
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-elevated text-label-2 hover:text-amber-400"
                  >
                    <Star className={`h-3.5 w-3.5 ${src.isDefault ? 'fill-amber-400 text-amber-400' : ''}`} />
                  </button>

                  <button
                      type="button"
                      onClick={() => openEditor(src)}
                      aria-label={`Edit ${src.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-elevated text-label-2 hover:text-white"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>

                  <button
                    type="button"
                    onClick={() => void deleteSource(src.id)}
                    aria-label={`Remove ${src.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-elevated text-label-2 hover:bg-red-500/15 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>


      {/* Add / Edit Source Modal */}
      {modalOpen && (
        <div
          role="dialog" aria-modal="true" aria-label="Source settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-white/10 bg-surface p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-label">
                {editingSource ? 'Edit Content Source' : 'Add Content Source'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-label-2 hover:bg-white/5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!editingSource && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-label-2">
                  Adapter Type
                </label>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {(
                    [
                      { id: 'm3u', label: 'M3U Playlist' },
                      { id: 'xtream', label: 'Xtream Codes' },
                      { id: 'stalker', label: 'Stalker Portal' },
                      { id: 'xmltv', label: 'XMLTV EPG' },
                    ] as Array<{ id: SourceType; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSourceType(opt.id)}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                        sourceType === opt.id
                          ? 'border-accent-text bg-accent-text/15 text-white'
                          : 'border-white/10 bg-canvas text-label-2 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-label-2">
                  Source Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Living Room IPTV"
                  className="h-10 w-full rounded-lg border border-white/10 bg-canvas px-3 text-sm text-label focus:border-accent-text focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-label-2">
                  {sourceType === 'xtream'
                    ? 'Portal URL'
                    : sourceType === 'stalker'
                    ? 'Portal Endpoint URL'
                    : sourceType === 'xmltv'
                    ? 'XMLTV URL (or upload file below)'
                    : 'Playlist URL (or upload .m3u file below)'}
                </label>
                <input
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder={
                    sourceType === 'xtream'
                      ? 'https://provider.example:8080'
                      : sourceType === 'stalker'
                      ? 'https://portal.example/c/'
                      : 'https://example.com/playlist.m3u'
                  }
                  className="h-10 w-full rounded-lg border border-white/10 bg-canvas px-3 text-sm text-label focus:border-accent-text focus:outline-none"
                />
              </div>

              {(sourceType === 'm3u' || sourceType === 'xmltv') && (
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={sourceType === 'm3u' ? '.m3u,.m3u8,.txt' : '.xml'}
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-elevated px-3 py-2 text-xs font-medium text-label hover:bg-hover"
                  >
                    <FileUp className="h-4 w-4 text-accent-text" />
                    <span>
                      {rawFileName
                        ? `Loaded: ${rawFileName}`
                        : `Import Local ${sourceType === 'm3u' ? '.M3U' : '.XML'} File`}
                    </span>
                  </button>
                </div>
              )}

              {sourceType === 'm3u' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-label-2">
                    Optional XMLTV EPG URL
                  </label>
                  <input
                    type="text"
                    value={xmltvUrl}
                    onChange={(e) => setXmltvUrl(e.target.value)}
                    placeholder="https://example.com/epg.xml"
                    className="h-10 w-full rounded-lg border border-white/10 bg-canvas px-3 text-sm text-label"
                  />
                </div>
              )}

              {sourceType === 'xtream' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-label-2">
                      Username
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="h-10 w-full rounded-lg border border-white/10 bg-canvas px-3 text-sm text-label"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-label-2">
                      Password
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={editingSource?.hasEncryptedSecret ? 'Saved in vault' : ''}
                      className="h-10 w-full rounded-lg border border-white/10 bg-canvas px-3 text-sm text-label"
                    />
                  </div>
                </div>
              )}

              {sourceType === 'stalker' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-label-2">
                    STB MAC Address
                  </label>
                  <input
                    type="text"
                    value={macAddress}
                    onChange={(e) => setMacAddress(e.target.value)}
                    placeholder="00:1A:79:XX:XX:XX"
                    className="h-10 w-full rounded-lg border border-white/10 bg-canvas px-3 font-[var(--font-mono)] text-sm text-label"
                  />
                  {([
                    ['Username (only if the portal asks)', username, setUsername, 'text'],
                    ['Password (only if the portal asks)', password, setPassword, 'password'],
                    ['Device ID (only if your provider gave one)', deviceId, setDeviceId, 'text'],
                    ['Serial number (only if your provider gave one)', serial, setSerial, 'text'],
                  ] as const).map(([label, value, set, type]) => (
                    <label key={label} className="mt-3 block text-xs font-medium text-label-2">
                      {label}
                      <input
                        type={type}
                        value={value}
                        onChange={(e) => set(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-canvas px-3 text-sm text-label"
                      />
                    </label>
                  ))}
                </div>
              )}

              {/* Profile Assignment */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-label-2">
                  Assign to Profiles
                </label>
                <div className="flex flex-wrap gap-2">
                  {profiles.map((p) => {
                    const checked = selectedProfileIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setSelectedProfileIds((prev) =>
                            checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                          )
                        }
                        className={`rounded-md border px-2.5 py-1 text-xs ${
                          checked
                            ? 'border-accent-text bg-accent-text/15 text-white'
                            : 'border-white/10 bg-canvas text-label-2'
                        }`}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-label-2">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  className="accent-accent-text"
                />
                Set as default source
              </label>
            </div>

            {formError && <p className="text-xs text-red-400">{formError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-label-2 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white hover:bg-accent-pressed disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save &amp; Sync</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
