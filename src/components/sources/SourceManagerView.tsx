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
import React, { useRef, useState } from 'react';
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
    setUniversalLinkOpen,
    toggleSamplePack,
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
      setXmltvUrl('');
      setSelectedProfileIds([settings.activeProfileId || 'profile_default']);
      setIsDefault(sources.length === 0);
    }
    setModalOpen(true);
  };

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
          <h1 className="text-xl font-bold tracking-tight text-[#f3f5f8]">Source Manager</h1>
          <p className="mt-0.5 text-xs text-[#9aa3b2]">
            Manage independent IPTV portals, M3U playlists, XMLTV guides, and direct stream adapters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setUniversalLinkOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#12151b] px-3.5 py-2 text-xs font-medium text-[#f3f5f8] hover:bg-[#181c24]"
          >
            <Link2 className="h-3.5 w-3.5 text-[#3b82f6]" />
            <span>Open / Classify URL</span>
          </button>

          <button
            type="button"
            onClick={() => openEditor()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#3b82f6] px-4 py-2 text-xs font-medium text-white hover:bg-[#2563eb]"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Add Source</span>
          </button>
        </div>
      </div>

      {actionFeedback && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#12151b] px-4 py-2.5 text-xs text-[#f3f5f8]">
          <span>{actionFeedback}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-[#9aa3b2] hover:text-white"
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
                  ? 'border-white/[0.08] bg-[#12151b]'
                  : 'border-white/[0.04] bg-[#0e1015] opacity-70'
              }`}
            >
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-base font-semibold text-[#f3f5f8]">{src.name}</span>
                    <span className="text-[#657083]">·</span>
                    <span className="font-[var(--font-mono)] uppercase text-[#9aa3b2]">
                      {src.type}
                    </span>
                    {src.isDefault && (
                      <>
                        <span className="text-[#657083]">·</span>
                        <span className="font-medium text-[#3b82f6]">Default</span>
                      </>
                    )}
                    {src.isSamplePack && (
                      <>
                        <span className="text-[#657083]">·</span>
                        <span className="text-[#9aa3b2]">Built-in Demo Pack</span>
                      </>
                    )}
                  </div>

                  {src.url && (
                    <p className="truncate font-[var(--font-mono)] text-[11px] text-[#657083]">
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
                          : 'text-[#9aa3b2]'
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
                      <span className="font-[var(--font-mono)] text-[11px] text-[#9aa3b2] tabular-nums">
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
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-[#181c24] px-2.5 text-xs font-medium text-[#f3f5f8] hover:bg-[#1f242f] disabled:opacity-50"
                  >
                    {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wifi className="h-3.5 w-3.5" />}
                    <span>Test</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSync(src.id)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-[#181c24] px-2.5 text-xs font-medium text-[#f3f5f8] hover:bg-[#1f242f] disabled:opacity-50"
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
                        ? 'bg-[#181c24] text-emerald-400 hover:bg-[#1f242f]'
                        : 'bg-[#0b0d10] text-[#657083] hover:text-white'
                    }`}
                  >
                    <Power className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void setDefaultSource(src.id)}
                    title="Set as default source"
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#181c24] text-[#9aa3b2] hover:text-amber-400"
                  >
                    <Star className={`h-3.5 w-3.5 ${src.isDefault ? 'fill-amber-400 text-amber-400' : ''}`} />
                  </button>

                  {!src.isSamplePack && (
                    <button
                      type="button"
                      onClick={() => openEditor(src)}
                      aria-label={`Edit ${src.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#181c24] text-[#9aa3b2] hover:text-white"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (src.isSamplePack) {
                        void toggleSamplePack(false);
                      } else {
                        void deleteSource(src.id);
                      }
                    }}
                    aria-label={`Remove ${src.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#181c24] text-[#9aa3b2] hover:bg-red-500/15 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Specialized Token Adapter Extension Point Card */}
      <div className="rounded-xl border border-white/[0.07] bg-[#12151b] p-4">
        <div className="flex items-start gap-3">
          <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-[#3b82f6]" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#f3f5f8]">
              Token Adapter Extension Layer
            </h2>
            <p className="text-xs leading-relaxed text-[#9aa3b2]">
              TVmate OP includes a typed <code className="font-[var(--font-mono)] text-[#f3f5f8]">TokenAdapter</code> registry for future specialized authentication and source-resolution tokens.
              {registeredTokenAdapters.length === 0
                ? ' No custom token adapters are currently loaded; unknown tokens remain untouched.'
                : ` ${registeredTokenAdapters.length} adapter(s) registered.`}
            </p>
          </div>
        </div>
      </div>

      {/* Add / Edit Source Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-white/10 bg-[#12151b] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#f3f5f8]">
                {editingSource ? 'Edit Content Source' : 'Add Content Source'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9aa3b2] hover:bg-white/5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!editingSource && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#9aa3b2]">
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
                          ? 'border-[#3b82f6] bg-[#3b82f6]/15 text-white'
                          : 'border-white/10 bg-[#0b0d10] text-[#9aa3b2] hover:text-white'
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
                <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
                  Source Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Living Room IPTV"
                  className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-[#f3f5f8] focus:border-[#3b82f6] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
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
                  className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-[#f3f5f8] focus:border-[#3b82f6] focus:outline-none"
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
                    className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#181c24] px-3 py-2 text-xs font-medium text-[#f3f5f8] hover:bg-[#1f242f]"
                  >
                    <FileUp className="h-4 w-4 text-[#3b82f6]" />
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
                  <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
                    Optional XMLTV EPG URL
                  </label>
                  <input
                    type="text"
                    value={xmltvUrl}
                    onChange={(e) => setXmltvUrl(e.target.value)}
                    placeholder="https://example.com/epg.xml"
                    className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-[#f3f5f8]"
                  />
                </div>
              )}

              {sourceType === 'xtream' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
                      Username
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-[#f3f5f8]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
                      Password
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={editingSource?.hasEncryptedSecret ? 'Saved in vault' : ''}
                      className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-[#f3f5f8]"
                    />
                  </div>
                </div>
              )}

              {sourceType === 'stalker' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
                    STB MAC Address
                  </label>
                  <input
                    type="text"
                    value={macAddress}
                    onChange={(e) => setMacAddress(e.target.value)}
                    placeholder="00:1A:79:XX:XX:XX"
                    className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 font-[var(--font-mono)] text-sm text-[#f3f5f8]"
                  />
                </div>
              )}

              {/* Profile Assignment */}
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#9aa3b2]">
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
                            ? 'border-[#3b82f6] bg-[#3b82f6]/15 text-white'
                            : 'border-white/10 bg-[#0b0d10] text-[#9aa3b2]'
                        }`}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#9aa3b2]">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  className="accent-[#3b82f6]"
                />
                Set as default source
              </label>
            </div>

            {formError && <p className="text-xs text-red-400">{formError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-[#9aa3b2] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-[#3b82f6] px-4 py-2 text-xs font-medium text-white hover:bg-[#2563eb] disabled:opacity-50"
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
