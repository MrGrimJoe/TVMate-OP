import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { refreshSourceData, testSourceConnection } from '../adapters/sourceRegistry';
import {
  buildSampleEpg,
  SAMPLE_CAMERAS,
  SAMPLE_CHANNELS,
  SAMPLE_SERIES,
  SAMPLE_SOURCE,
  SAMPLE_SOURCE_ID,
  SAMPLE_VOD,
} from '../data/samplePack';
import { localDb } from '../db/indexedDb';
import { credentialVault, hashPin, redactUrl } from '../security/cryptoVault';
import type {
  AppSection,
  AppSettings,
  CameraSource,
  Channel,
  EpgProgram,
  FavoriteItem,
  HistoryEntry,
  MediaSource,
  PlaybackTarget,
  SeriesItem,
  UserProfile,
  VodItem,
} from '../types/media';

const DEFAULT_PROFILE: UserProfile = {
  id: 'profile_default',
  name: 'Primary',
  isKidSafe: false,
  createdAt: Date.now(),
};

const DEFAULT_SETTINGS: AppSettings = {
  activeProfileId: 'profile_default',
  activeSourceFilterId: 'all',
  lockedGroups: [],
  lockedChannelIds: [],
  hiddenGroups: [],
  defaultAspectRatio: 'fit',
  defaultPlaybackSpeed: 1,
  autoReconnect: true,
  preferLowLatencyHls: false,
  cameraDefaultLayout: 4,
  showSamplePack: true,
  vaultEnabled: false,
};

interface AppContextValue {
  ready: boolean;
  section: AppSection;
  setSection: (s: AppSection) => void;
  sources: MediaSource[];
  channels: Channel[];
  vod: VodItem[];
  series: SeriesItem[];
  epg: EpgProgram[];
  cameras: CameraSource[];
  favorites: FavoriteItem[];
  history: HistoryEntry[];
  profiles: UserProfile[];
  settings: AppSettings;
  activePlayback: PlaybackTarget | null;
  playMedia: (target: PlaybackTarget) => void;
  closePlayer: () => void;
  selectedVod: VodItem | null;
  setSelectedVod: (item: VodItem | null) => void;
  selectedSeries: SeriesItem | null;
  setSelectedSeries: (item: SeriesItem | null) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  universalLinkOpen: boolean;
  setUniversalLinkOpen: (open: boolean) => void;
  parentalUnlocked: boolean;
  verifyParentalPin: (pin: string) => Promise<boolean>;
  lockParental: () => void;
  setParentalPin: (pin: string) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  toggleFavorite: (item: Omit<FavoriteItem, 'id' | 'addedAt'>) => Promise<void>;
  isFavorite: (kind: FavoriteItem['kind'], itemId: string) => boolean;
  recordPlaybackProgress: (target: PlaybackTarget, positionSeconds: number, durationSeconds: number) => Promise<void>;
  clearWatchHistory: () => Promise<void>;
  saveSource: (
    source: MediaSource,
    options?: { plainSecret?: string; rawPlaylistText?: string; rawXmltvText?: string; syncAfterSave?: boolean }
  ) => Promise<{ ok: boolean; message: string; warnings?: string[] }>;
  deleteSource: (sourceId: string) => Promise<void>;
  toggleSourceEnabled: (sourceId: string) => Promise<void>;
  setDefaultSource: (sourceId: string) => Promise<void>;
  syncSource: (sourceId: string) => Promise<{ ok: boolean; message: string; warnings?: string[] }>;
  testSource: (sourceId: string) => Promise<{ ok: boolean; message: string }>;
  saveCamera: (camera: CameraSource, plainSecret?: string) => Promise<void>;
  deleteCamera: (cameraId: string) => Promise<void>;
  reorderCameras: (orderedIds: string[]) => Promise<void>;
  saveProfile: (profile: UserProfile) => Promise<void>;
  deleteProfile: (profileId: string) => Promise<void>;
  toggleSamplePack: (enabled: boolean) => Promise<void>;
  resetAllAppData: () => Promise<void>;
  vaultUnlocked: boolean;
  unlockVault: (passphrase: string) => Promise<boolean>;
  lockVault: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [section, setSection] = useState<AppSection>('home');
  const [sources, setSources] = useState<MediaSource[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [vod, setVod] = useState<VodItem[]>([]);
  const [series, setSeries] = useState<SeriesItem[]>([]);
  const [epg, setEpg] = useState<EpgProgram[]>([]);
  const [cameras, setCameras] = useState<CameraSource[]>([]);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [profiles, setProfiles] = useState<UserProfile[]>([DEFAULT_PROFILE]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const [activePlayback, setActivePlayback] = useState<PlaybackTarget | null>(null);
  const [selectedVod, setSelectedVod] = useState<VodItem | null>(null);
  const [selectedSeries, setSelectedSeries] = useState<SeriesItem | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [universalLinkOpen, setUniversalLinkOpen] = useState(false);
  const [parentalUnlocked, setParentalUnlocked] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);

  const loadAllFromDb = useCallback(async () => {
    try {
      const [
        dbSources,
        dbChannels,
        dbVod,
        dbSeries,
        dbEpg,
        dbCameras,
        dbFavorites,
        dbHistory,
        dbProfiles,
        dbSettings,
      ] = await Promise.all([
        localDb.getSources(),
        localDb.getChannels(),
        localDb.getVod(),
        localDb.getSeries(),
        localDb.getEpg(),
        localDb.getCameras(),
        localDb.getFavorites(),
        localDb.getHistory(),
        localDb.getProfiles(),
        localDb.getSettings(),
      ]);

      const resolvedSettings = dbSettings ? { ...DEFAULT_SETTINGS, ...dbSettings } : DEFAULT_SETTINGS;
      const resolvedProfiles = dbProfiles.length > 0 ? dbProfiles : [DEFAULT_PROFILE];

      if (dbProfiles.length === 0) {
        await localDb.saveProfile(DEFAULT_PROFILE);
      }

      // First run initialization: seed Open Media Demo Pack if enabled & empty
      let nextSources = dbSources;
      let nextChannels = dbChannels;
      let nextVod = dbVod;
      let nextSeries = dbSeries;
      let nextEpg = dbEpg;
      let nextCameras = dbCameras;

      if (dbSources.length === 0 && resolvedSettings.showSamplePack) {
        const sampleEpg = buildSampleEpg();
        await Promise.all([
          localDb.saveSource(SAMPLE_SOURCE),
          localDb.replaceSourceChannels(SAMPLE_SOURCE_ID, SAMPLE_CHANNELS),
          localDb.replaceSourceVod(SAMPLE_SOURCE_ID, SAMPLE_VOD),
          localDb.replaceSourceSeries(SAMPLE_SOURCE_ID, SAMPLE_SERIES),
          localDb.replaceSourceEpg(SAMPLE_SOURCE_ID, sampleEpg),
          ...SAMPLE_CAMERAS.map((c) => localDb.saveCamera(c)),
          localDb.saveSettings(resolvedSettings),
        ]);
        nextSources = [SAMPLE_SOURCE];
        nextChannels = SAMPLE_CHANNELS;
        nextVod = SAMPLE_VOD;
        nextSeries = SAMPLE_SERIES;
        nextEpg = sampleEpg;
        nextCameras = SAMPLE_CAMERAS;
      }

      setSources(nextSources);
      setChannels(nextChannels);
      setVod(nextVod);
      setSeries(nextSeries);
      setEpg(nextEpg);
      setCameras(nextCameras.sort((a, b) => a.order - b.order));
      setFavorites(dbFavorites.sort((a, b) => b.addedAt - a.addedAt));
      setHistory(dbHistory.sort((a, b) => b.updatedAt - a.updatedAt));
      setProfiles(resolvedProfiles);
      setSettings(resolvedSettings);
    } catch {
      // Fallback to in-memory sample pack if IndexedDB is blocked in private mode
      setSources([SAMPLE_SOURCE]);
      setChannels(SAMPLE_CHANNELS);
      setVod(SAMPLE_VOD);
      setSeries(SAMPLE_SERIES);
      setEpg(buildSampleEpg());
      setCameras(SAMPLE_CAMERAS);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void loadAllFromDb();
  }, [loadAllFromDb]);

  // Global keyboard shortcuts (Cmd/Ctrl+K for search, Escape to close overlays)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (searchOpen) setSearchOpen(false);
        else if (universalLinkOpen) setUniversalLinkOpen(false);
        else if (selectedVod) setSelectedVod(null);
        else if (selectedSeries) setSelectedSeries(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchOpen, universalLinkOpen, selectedVod, selectedSeries]);

  // Filter catalog cleanly by enabled sources, active profile, and active source selector
  const visibleSourceIds = useMemo(() => {
    const activeProfileId = settings.activeProfileId;
    const enabled = sources.filter(
      (s) =>
        s.enabled &&
        (s.profileIds.length === 0 || s.profileIds.includes(activeProfileId)) &&
        (settings.activeSourceFilterId === 'all' || s.id === settings.activeSourceFilterId)
    );
    return new Set(enabled.map((s) => s.id));
  }, [sources, settings.activeProfileId, settings.activeSourceFilterId]);

  const filteredChannels = useMemo(
    () => channels.filter((c) => visibleSourceIds.has(c.sourceId)),
    [channels, visibleSourceIds]
  );
  const filteredVod = useMemo(
    () => vod.filter((v) => visibleSourceIds.has(v.sourceId)),
    [vod, visibleSourceIds]
  );
  const filteredSeries = useMemo(
    () => series.filter((s) => visibleSourceIds.has(s.sourceId)),
    [series, visibleSourceIds]
  );
  const filteredEpg = useMemo(
    () => epg.filter((e) => visibleSourceIds.has(e.sourceId)),
    [epg, visibleSourceIds]
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const next = { ...settings, ...patch };
      setSettings(next);
      await localDb.saveSettings(next).catch(() => {});
    },
    [settings]
  );

  const verifyParentalPin = useCallback(
    async (pin: string) => {
      if (!settings.parentalPinHash) {
        setParentalUnlocked(true);
        return true;
      }
      const hashed = await hashPin(pin);
      if (hashed === settings.parentalPinHash) {
        setParentalUnlocked(true);
        return true;
      }
      return false;
    },
    [settings.parentalPinHash]
  );

  const lockParental = useCallback(() => setParentalUnlocked(false), []);

  const setParentalPin = useCallback(
    async (pin: string) => {
      if (!pin.trim()) {
        await updateSettings({ parentalPinHash: undefined });
        setParentalUnlocked(true);
        return;
      }
      const hashed = await hashPin(pin.trim());
      await updateSettings({ parentalPinHash: hashed });
      setParentalUnlocked(false);
    },
    [updateSettings]
  );

  const recordPlaybackProgress = useCallback(
    async (target: PlaybackTarget, positionSeconds: number, durationSeconds: number) => {
      const id = `${target.kind}_${target.id}`;
      const entry: HistoryEntry = {
        id,
        itemId: target.id,
        kind: target.kind === 'camera' ? 'direct' : target.kind,
        sourceId: target.sourceId,
        title: target.title,
        subtitle: target.subtitle,
        image: target.poster,
        // Never persist embedded credentials inside history records
        streamUrl: redactUrl(target.streamUrl) === target.streamUrl ? target.streamUrl : '',
        formatHint: target.formatHint,
        positionSeconds: Math.floor(positionSeconds),
        durationSeconds: Math.floor(durationSeconds),
        updatedAt: Date.now(),
        seriesId: target.seriesId,
        seasonNumber: target.seasonNumber,
        episodeNumber: target.episodeNumber,
      };

      setHistory((prev) => {
        const filtered = prev.filter((h) => h.id !== id);
        return [entry, ...filtered].slice(0, 60);
      });
      await localDb.saveHistory(entry).catch(() => {});
    },
    []
  );

  const playMedia = useCallback(
    (target: PlaybackTarget) => {
      // Check for saved resume position if VOD or Episode
      let nextTarget = target;
      if (!target.isLive && target.resumePositionSeconds === undefined) {
        const existing = history.find((h) => h.itemId === target.id && h.kind === target.kind);
        if (existing && existing.positionSeconds > 5 && existing.durationSeconds > 30) {
          if (existing.positionSeconds < existing.durationSeconds * 0.94) {
            nextTarget = { ...target, resumePositionSeconds: existing.positionSeconds };
          }
        }
      }
      setActivePlayback(nextTarget);
      if (target.kind !== 'camera') {
        void recordPlaybackProgress(
          nextTarget,
          nextTarget.resumePositionSeconds || 0,
          0
        );
      }
    },
    [history, recordPlaybackProgress]
  );

  const closePlayer = useCallback(() => {
    setActivePlayback(null);
  }, []);

  const clearWatchHistory = useCallback(async () => {
    setHistory([]);
    await localDb.clearHistory().catch(() => {});
  }, []);

  const isFavorite = useCallback(
    (kind: FavoriteItem['kind'], itemId: string) =>
      favorites.some((f) => f.kind === kind && f.itemId === itemId),
    [favorites]
  );

  const toggleFavorite = useCallback(
    async (item: Omit<FavoriteItem, 'id' | 'addedAt'>) => {
      const id = `${item.kind}_${item.itemId}`;
      const existing = favorites.find((f) => f.id === id);
      if (existing) {
        setFavorites((prev) => prev.filter((f) => f.id !== id));
        await localDb.deleteFavorite(id).catch(() => {});
      } else {
        const fav: FavoriteItem = { ...item, id, addedAt: Date.now() };
        setFavorites((prev) => [fav, ...prev]);
        await localDb.saveFavorite(fav).catch(() => {});
      }
    },
    [favorites]
  );

  const saveSource = useCallback(
    async (
      source: MediaSource,
      options?: { plainSecret?: string; rawPlaylistText?: string; rawXmltvText?: string; syncAfterSave?: boolean }
    ) => {
      let prepared = { ...source };
      if (options?.plainSecret) {
        const secretId = prepared.secretRefId || `sec_${prepared.id}`;
        prepared.secretRefId = secretId;
        if (settings.vaultEnabled && credentialVault.isUnlocked()) {
          const enc = await credentialVault.encryptSecret(secretId, options.plainSecret);
          await localDb.saveVaultSecret(enc);
          prepared.hasEncryptedSecret = true;
        } else {
          // Hold only in memory for this session unless encrypted vault is active
          credentialVault.setSessionSecret(secretId, options.plainSecret);
          prepared.hasEncryptedSecret = false;
        }
      }

      if (prepared.isDefault) {
        const others = sources.filter((s) => s.id !== prepared.id && s.isDefault);
        for (const o of others) {
          await localDb.saveSource({ ...o, isDefault: false });
        }
      }

      await localDb.saveSource(prepared);

      if (options?.syncAfterSave !== false && (prepared.type === 'm3u' || prepared.type === 'xmltv' || prepared.type === 'xtream' || prepared.type === 'stalker')) {
        try {
          const outcome = await refreshSourceData(prepared, {
            overrideSecret: options?.plainSecret,
            rawPlaylistText: options?.rawPlaylistText,
            rawXmltvText: options?.rawXmltvText,
          });
          await loadAllFromDb();
          return {
            ok: true,
            message: outcome.source.status.message || 'Source synced successfully.',
            warnings: outcome.warnings,
          };
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : 'Sync failed.';
          const errored: MediaSource = {
            ...prepared,
            status: { state: 'error', message: errMsg, checkedAt: Date.now() },
          };
          await localDb.saveSource(errored);
          await loadAllFromDb();
          return { ok: false, message: errMsg };
        }
      }

      await loadAllFromDb();
      return { ok: true, message: 'Source saved.' };
    },
    [sources, settings.vaultEnabled, loadAllFromDb]
  );

  const deleteSource = useCallback(
    async (sourceId: string) => {
      await localDb.deleteSourceAndCatalog(sourceId);
      if (settings.activeSourceFilterId === sourceId) {
        await updateSettings({ activeSourceFilterId: 'all' });
      }
      await loadAllFromDb();
    },
    [settings.activeSourceFilterId, updateSettings, loadAllFromDb]
  );

  const toggleSourceEnabled = useCallback(
    async (sourceId: string) => {
      const target = sources.find((s) => s.id === sourceId);
      if (!target) return;
      await localDb.saveSource({ ...target, enabled: !target.enabled });
      await loadAllFromDb();
    },
    [sources, loadAllFromDb]
  );

  const setDefaultSource = useCallback(
    async (sourceId: string) => {
      for (const s of sources) {
        if (s.id === sourceId || s.isDefault) {
          await localDb.saveSource({ ...s, isDefault: s.id === sourceId });
        }
      }
      await loadAllFromDb();
    },
    [sources, loadAllFromDb]
  );

  const syncSource = useCallback(
    async (sourceId: string) => {
      const target = sources.find((s) => s.id === sourceId);
      if (!target) return { ok: false, message: 'Source not found.' };
      if (target.isSamplePack) {
        const sampleEpg = buildSampleEpg();
        await localDb.replaceSourceEpg(SAMPLE_SOURCE_ID, sampleEpg);
        await loadAllFromDb();
        return { ok: true, message: 'Open Media Demo Pack refreshed.' };
      }

      try {
        const outcome = await refreshSourceData(target);
        await loadAllFromDb();
        return {
          ok: true,
          message: outcome.source.status.message || 'Source refreshed.',
          warnings: outcome.warnings,
        };
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Refresh failed.';
        await localDb.saveSource({
          ...target,
          status: { state: 'error', message: errMsg, checkedAt: Date.now() },
        });
        await loadAllFromDb();
        return { ok: false, message: errMsg };
      }
    },
    [sources, loadAllFromDb]
  );

  const testSource = useCallback(
    async (sourceId: string) => {
      const target = sources.find((s) => s.id === sourceId);
      if (!target) return { ok: false, message: 'Source not found.' };
      const res = await testSourceConnection(target);
      await localDb.saveSource({
        ...target,
        status: {
          state: res.ok ? 'connected' : 'error',
          message: res.message,
          checkedAt: Date.now(),
        },
      });
      await loadAllFromDb();
      return res;
    },
    [sources, loadAllFromDb]
  );

  const saveCamera = useCallback(
    async (camera: CameraSource, plainSecret?: string) => {
      const prepared = { ...camera };
      if (plainSecret) {
        const secretId = prepared.secretRefId || `cam_sec_${prepared.id}`;
        prepared.secretRefId = secretId;
        if (settings.vaultEnabled && credentialVault.isUnlocked()) {
          const enc = await credentialVault.encryptSecret(secretId, plainSecret);
          await localDb.saveVaultSecret(enc);
          prepared.hasEncryptedSecret = true;
        } else {
          credentialVault.setSessionSecret(secretId, plainSecret);
        }
      }
      await localDb.saveCamera(prepared);
      await loadAllFromDb();
    },
    [settings.vaultEnabled, loadAllFromDb]
  );

  const deleteCamera = useCallback(
    async (cameraId: string) => {
      await localDb.deleteCamera(cameraId);
      await loadAllFromDb();
    },
    [loadAllFromDb]
  );

  const reorderCameras = useCallback(
    async (orderedIds: string[]) => {
      const map = new Map(cameras.map((c) => [c.id, c]));
      const next: CameraSource[] = [];
      for (let i = 0; i < orderedIds.length; i++) {
        const cam = map.get(orderedIds[i]);
        if (cam) {
          const updated = { ...cam, order: i };
          next.push(updated);
          await localDb.saveCamera(updated);
        }
      }
      setCameras(next);
    },
    [cameras]
  );

  const saveProfile = useCallback(
    async (profile: UserProfile) => {
      await localDb.saveProfile(profile);
      await loadAllFromDb();
    },
    [loadAllFromDb]
  );

  const deleteProfile = useCallback(
    async (profileId: string) => {
      if (profileId === 'profile_default') return;
      await localDb.deleteProfile(profileId);
      if (settings.activeProfileId === profileId) {
        await updateSettings({ activeProfileId: 'profile_default' });
      }
      await loadAllFromDb();
    },
    [settings.activeProfileId, updateSettings, loadAllFromDb]
  );

  const toggleSamplePack = useCallback(
    async (enabled: boolean) => {
      await updateSettings({ showSamplePack: enabled });
      if (enabled) {
        const sampleEpg = buildSampleEpg();
        await Promise.all([
          localDb.saveSource(SAMPLE_SOURCE),
          localDb.replaceSourceChannels(SAMPLE_SOURCE_ID, SAMPLE_CHANNELS),
          localDb.replaceSourceVod(SAMPLE_SOURCE_ID, SAMPLE_VOD),
          localDb.replaceSourceSeries(SAMPLE_SOURCE_ID, SAMPLE_SERIES),
          localDb.replaceSourceEpg(SAMPLE_SOURCE_ID, sampleEpg),
        ]);
      } else {
        await localDb.deleteSourceAndCatalog(SAMPLE_SOURCE_ID);
      }
      await loadAllFromDb();
    },
    [updateSettings, loadAllFromDb]
  );

  const resetAllAppData = useCallback(async () => {
    credentialVault.lock();
    setVaultUnlocked(false);
    await localDb.clearAllData();
    await loadAllFromDb();
  }, [loadAllFromDb]);

  const unlockVault = useCallback(async (passphrase: string) => {
    try {
      const secrets = await localDb.getVaultSecrets();
      if (secrets.length > 0) {
        await credentialVault.decryptSecret(secrets[0], passphrase);
        for (let i = 1; i < secrets.length; i++) {
          await credentialVault.decryptSecret(secrets[i]);
        }
      } else {
        await credentialVault.deriveKey(passphrase);
      }
      setVaultUnlocked(true);
      return true;
    } catch {
      return false;
    }
  }, []);

  const lockVault = useCallback(() => {
    credentialVault.lock();
    setVaultUnlocked(false);
  }, []);

  const value: AppContextValue = {
    ready,
    section,
    setSection,
    sources,
    channels: filteredChannels,
    vod: filteredVod,
    series: filteredSeries,
    epg: filteredEpg,
    cameras,
    favorites,
    history,
    profiles,
    settings,
    activePlayback,
    playMedia,
    closePlayer,
    selectedVod,
    setSelectedVod,
    selectedSeries,
    setSelectedSeries,
    searchOpen,
    setSearchOpen,
    universalLinkOpen,
    setUniversalLinkOpen,
    parentalUnlocked,
    verifyParentalPin,
    lockParental,
    setParentalPin,
    updateSettings,
    toggleFavorite,
    isFavorite,
    recordPlaybackProgress,
    clearWatchHistory,
    saveSource,
    deleteSource,
    toggleSourceEnabled,
    setDefaultSource,
    syncSource,
    testSource,
    saveCamera,
    deleteCamera,
    reorderCameras,
    saveProfile,
    deleteProfile,
    toggleSamplePack,
    resetAllAppData,
    vaultUnlocked,
    unlockVault,
    lockVault,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
