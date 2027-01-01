import { applyGuideOffsets } from '../media/guideOffset';
import { looksLikeTv } from '../platform/tv';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { deriveCapabilities, planNavigation, type Capabilities, type NavPlan } from '../media/capabilities';
import { orderChannels } from '../media/channels';
import { sealForDevice } from '../security/deviceSecret';
import { refreshSourceData, resolveStreamUrl, streamNeedsResolution, testSourceConnection } from '../adapters/sourceRegistry';
import { dueSources } from '../adapters/autoRefresh';
import { sortByTitle } from '../db/order';
import { removeDemoContent } from '../db/legacyDemo';
import { localDb } from '../db/indexedDb';
import { credentialVault, redactUrl } from '../security/cryptoVault';
import { useParental, useVault } from './security';
import { isAgeRestricted } from '../media/restricted';
import { nativePlayerError } from '../platform/host';
import type {
  AppSection,
  AppSettings,
  CameraSource,
  Channel,
  DrmConfig,
  EpgProgram,
  FavoriteItem,
  HistoryEntry,
  MediaSource,
  PlaybackTarget,
  Season,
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
  theme: 'dark',
  activeSourceFilterId: 'all',
  lockedGroups: [],
  lockedChannelIds: [],
  hiddenGroups: [],
  appearance: 'standard',
  defaultAspectRatio: 'fit',
  defaultPlaybackSpeed: 1,
  autoReconnect: true,
  preferLowLatencyHls: false,
  cameraDefaultLayout: 4,
  vaultEnabled: false,
};

interface AppContextValue {
  ready: boolean;
  section: AppSection;
  setSection: (s: AppSection) => void;
  /** What the user's sources actually contain. The interface is built from this. */
  capabilities: Capabilities;
  /** Which sections and menus are worth showing for that content. */
  navPlan: NavPlan;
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
  /** True while any source is syncing in the background. */
  isSyncing: boolean;
  playMedia: (target: PlaybackTarget) => void;
  /** Rebuilds a playable target for a history entry from the current catalog. Null when it is no longer available. */
  resolveHistoryTarget: (entry: HistoryEntry) => PlaybackTarget | null;
  closePlayer: () => void;
  /** Stores seasons/episodes fetched lazily from a provider so they survive reloads and can be resumed. */
  cacheSeriesSeasons: (seriesId: string, seasons: Season[]) => Promise<void>;
  selectedVod: VodItem | null;
  setSelectedVod: (item: VodItem | null) => void;
  selectedSeries: SeriesItem | null;
  setSelectedSeries: (item: SeriesItem | null) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  parentalUnlocked: boolean;
  verifyParentalPin: (pin: string) => Promise<boolean>;
  lockParental: () => void;
  unlockParental: () => void;
  /** Something age restricted waiting for the lock to be opened. */
  pendingPlay: PlaybackTarget | null;
  cancelPendingPlay: () => void;
  setParentalPin: (pin: string) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  toggleFavorite: (item: Omit<FavoriteItem, 'id' | 'addedAt'>) => Promise<void>;
  isFavorite: (kind: FavoriteItem['kind'], itemId: string) => boolean;
  recordPlaybackProgress: (target: PlaybackTarget, positionSeconds: number, durationSeconds: number) => Promise<void>;
  clearWatchHistory: () => Promise<void>;
  saveSource: (
    source: MediaSource,
    options?: { plainSecret?: string; rawPlaylistText?: string; rawXmltvText?: string; syncAfterSave?: boolean; rememberOnDevice?: boolean }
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

  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  const [syncCount, setSyncCount] = useState(0);
  /** Wraps a background sync so the interface can show it quietly instead of with banners. */
  const trackSync = useCallback(async <T,>(work: Promise<T>): Promise<T> => {
    setSyncCount((n) => n + 1);
    try {
      return await work;
    } finally {
      setSyncCount((n) => n - 1);
    }
  }, []);
  const playRequestRef = useRef(0);
  const historyRef = useRef<HistoryEntry[]>([]);
  historyRef.current = history;

  const refreshSources = useCallback(async () => {
    setSources(await localDb.getSources());
  }, []);
  const refreshCameras = useCallback(async () => {
    const list = await localDb.getCameras();
    setCameras(list.sort((a, b) => a.order - b.order));
  }, []);
  const refreshProfiles = useCallback(async () => {
    const list = await localDb.getProfiles();
    setProfiles(list.length > 0 ? list : [DEFAULT_PROFILE]);
  }, []);

  const loadAllFromDb = useCallback(async () => {
    try {
      await removeDemoContent().catch(() => {});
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

      // Scrub stream URLs that older builds stored for catalog items (they can embed credentials).
      const scrubbedHistory = dbHistory.map((h) =>
        h.kind !== 'direct' && h.streamUrl ? { ...h, streamUrl: '' } : h
      );
      void Promise.all(
        scrubbedHistory.filter((h, i) => h !== dbHistory[i]).map((h) => localDb.saveHistory(h))
      ).catch(() => {});

      settingsRef.current = resolvedSettings;
      setSources(dbSources);
      // IndexedDB hands records back in key order (text), so restore the provider's own order.
      setChannels(orderChannels(dbChannels, dbSources));
      setVod(sortByTitle(dbVod));
      setSeries(sortByTitle(dbSeries));
      setEpg(dbEpg);
      setCameras([...dbCameras].sort((a, b) => a.order - b.order));
      setFavorites(dbFavorites.sort((a, b) => b.addedAt - a.addedAt));
      setHistory(scrubbedHistory.sort((a, b) => b.updatedAt - a.updatedAt));
      setProfiles(resolvedProfiles);
      setSettings(resolvedSettings);
    } catch {
      // IndexedDB is blocked (some private modes): start empty.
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
        else if (selectedVod) setSelectedVod(null);
        else if (selectedSeries) setSelectedSeries(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchOpen, selectedVod, selectedSeries]);

  // A long sync announces the parts that are ready before it finishes.
  useEffect(() => {
    const reload = () => void loadAllFromDb();
    window.addEventListener('tvmate:catalog', reload);
    return () => window.removeEventListener('tvmate:catalog', reload);
  }, [loadAllFromDb]);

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

  const lockedGroupSet = useMemo(() => new Set(settings.lockedGroups), [settings.lockedGroups]);
  const lockedChannelSet = useMemo(() => new Set(settings.lockedChannelIds), [settings.lockedChannelIds]);
  const hiddenGroupSet = useMemo(() => new Set(settings.hiddenGroups), [settings.hiddenGroups]);
  const isKidSafeProfile = useMemo(
    () => Boolean(profiles.find((p) => p.id === settings.activeProfileId)?.isKidSafe),
    [profiles, settings.activeProfileId]
  );

  const isChannelLocked = useCallback(
    (ch: Channel) => Boolean(ch.locked) || lockedChannelSet.has(ch.id) || lockedGroupSet.has(ch.group) || isAgeRestricted(ch),
    [lockedChannelSet, lockedGroupSet]
  );

  // A kid-safe profile never sees locked or hidden channels, so they cannot be reached from any screen.
  const filteredChannels = useMemo(
    () =>
      channels.filter(
        (c) =>
          visibleSourceIds.has(c.sourceId) &&
          !(isKidSafeProfile && (isChannelLocked(c) || hiddenGroupSet.has(c.group)))
      ),
    [channels, visibleSourceIds, isKidSafeProfile, isChannelLocked, hiddenGroupSet]
  );
  const filteredVod = useMemo(
    () => vod.filter((v) => visibleSourceIds.has(v.sourceId) && !(isKidSafeProfile && isAgeRestricted(v))),
    [vod, visibleSourceIds, isKidSafeProfile]
  );
  const filteredSeries = useMemo(
    () => series.filter((s) => visibleSourceIds.has(s.sourceId) && !(isKidSafeProfile && isAgeRestricted(s))),
    [series, visibleSourceIds, isKidSafeProfile]
  );
  const filteredEpg = useMemo(
    () => applyGuideOffsets(epg.filter((e) => visibleSourceIds.has(e.sourceId)), sources),
    [epg, visibleSourceIds, sources]
  );

  const capabilities = useMemo(
    () => deriveCapabilities({ channels: filteredChannels, vod: filteredVod, series: filteredSeries, cameras, epg: filteredEpg, favorites, history }),
    [filteredChannels, filteredVod, filteredSeries, cameras, filteredEpg, favorites, history]
  );
  const navPlan = useMemo(() => planNavigation(capabilities), [capabilities]);

  // A phone opens straight on the picture; everything else opens where it did before.
  const landing: AppSection =
    typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches &&
    !looksLikeTv(navigator.userAgent, window.location.search) && navPlan.primary.includes('live')
      ? 'live'
      : navPlan.landing;

  // Land on a screen that has something in it, and leave one that no longer does.
  const landedRef = useRef(false);
  const hadContentRef = useRef(false);
  useEffect(() => {
    if (!ready) return;
    const contentSections: AppSection[] = ['home', 'live', 'guide', 'vod', 'series', 'favorites'];
    const hasContent = capabilities.contentSections > 0;
    const missing = contentSections.includes(section) && !navPlan.primary.includes(section);
    const firstContent = hasContent && !hadContentRef.current && landedRef.current;
    if (!landedRef.current || missing) {
      landedRef.current = true;
      // Only move if nothing else (a deep link) changed the section in this same commit.
      if (missing || section === 'home') setSection((cur) => (cur === section ? landing : cur));
    } else if (firstContent && section === 'sources') {
      // The first source just finished syncing: take the user to what it brought.
      setSection(landing);
    }
    hadContentRef.current = hasContent;
  }, [ready, navPlan, landing, section, capabilities.contentSections]);

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      // Read from a ref so two updates in the same tick cannot overwrite each other.
      const next = { ...settingsRef.current, ...patch };
      settingsRef.current = next;
      setSettings(next);
      await localDb.saveSettings(next).catch(() => {});
    },
    []
  );

  const { parentalUnlocked, verifyParentalPin, lockParental, unlockParental, setParentalPin } = useParental(settings, updateSettings);
  const [pendingPlay, setPendingPlay] = useState<PlaybackTarget | null>(null);
  const cancelPendingPlay = useCallback(() => setPendingPlay(null), []);
  const { vaultUnlocked, unlockVault, lockVault } = useVault();

  const recordPlaybackProgress = useCallback(
    async (target: PlaybackTarget, positionSeconds: number, durationSeconds: number) => {
      if (target.kind === 'camera') return;
      const id = `${target.kind}_${target.id}`;
      const existing = historyRef.current.find((h) => h.id === id);
      const hasProgress = durationSeconds > 0;

      // Catalog items are looked up again by id when replayed, so their stream URLs (which can carry
      // provider credentials) are never written to history. Only user-pasted direct links keep a URL,
      // and only when it contains nothing that looks like a credential or DRM config.
      const hasDrm = Boolean(target.drm && target.drm.length > 0);
      const keepUrl =
        target.kind === 'direct' && !hasDrm && redactUrl(target.streamUrl) === target.streamUrl;

      const entry: HistoryEntry = {
        id,
        itemId: target.id,
        kind: target.kind,
        sourceId: target.sourceId,
        title: target.title,
        subtitle: target.subtitle,
        image: target.poster,
        streamUrl: keepUrl ? target.streamUrl : '',
        formatHint: target.formatHint,
        // Starting playback reports duration 0; that must not erase a saved resume point.
        positionSeconds: hasProgress ? Math.floor(positionSeconds) : existing?.positionSeconds ?? 0,
        durationSeconds: hasProgress ? Math.floor(durationSeconds) : existing?.durationSeconds ?? 0,
        hasDrm: hasDrm || undefined,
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

  /** Finds DRM settings for a catalog item so every entry point (rails, search, history) plays protected streams. */
  const findDrmForTarget = useCallback(
    (target: PlaybackTarget): DrmConfig[] | undefined => {
      if (target.kind === 'channel') return channels.find((c) => c.id === target.id)?.drm;
      if (target.kind === 'vod') return vod.find((v) => v.id === target.id)?.drm;
      if (target.kind === 'episode') {
        for (const show of series) {
          for (const season of show.seasons) {
            const ep = season.episodes.find((e) => e.id === target.id);
            if (ep) return ep.drm;
          }
        }
      }
      return undefined;
    },
    [channels, vod, series]
  );

  const resolveHistoryTarget = useCallback(
    (entry: HistoryEntry): PlaybackTarget | null => {
      const resume = entry.positionSeconds > 5 ? entry.positionSeconds : undefined;

      if (entry.kind === 'channel') {
        const ch = filteredChannels.find((c) => c.id === entry.itemId);
        if (!ch) return null;
        return {
          id: ch.id,
          kind: 'channel',
          sourceId: ch.sourceId,
          title: ch.name,
          subtitle: ch.group,
          streamUrl: ch.streamUrl,
          formatHint: ch.formatHint,
          poster: ch.logo,
          isLive: true,
          supportsTimeshift: ch.supportsCatchup,
          epgId: ch.epgId,
          channelNumber: ch.number,
          drm: ch.drm,
        };
      }

      if (entry.kind === 'vod') {
        const item = filteredVod.find((v) => v.id === entry.itemId);
        if (!item) return null;
        return {
          id: item.id,
          kind: 'vod',
          sourceId: item.sourceId,
          title: item.title,
          streamUrl: item.streamUrl,
          formatHint: item.formatHint,
          poster: item.poster,
          isLive: false,
          resumePositionSeconds: resume,
          drm: item.drm,
        };
      }

      if (entry.kind === 'episode') {
        for (const show of filteredSeries) {
          for (const season of show.seasons) {
            const ep = season.episodes.find((e) => e.id === entry.itemId);
            if (ep) {
              return {
                id: ep.id,
                kind: 'episode',
                sourceId: show.sourceId,
                title: show.title,
                subtitle: `S${ep.seasonNumber} E${ep.episodeNumber} · ${ep.title}`,
                streamUrl: ep.streamUrl,
                formatHint: ep.formatHint,
                poster: ep.thumbnail || show.poster,
                isLive: false,
                resumePositionSeconds: resume,
                seriesId: show.id,
                seasonNumber: ep.seasonNumber,
                episodeNumber: ep.episodeNumber,
                drm: ep.drm,
              };
            }
          }
        }
        return null;
      }

      // Direct links keep their own URL, unless it was withheld because it looked sensitive.
      if (!entry.streamUrl || entry.hasDrm) return null;
      return {
        id: entry.itemId,
        kind: 'direct',
        sourceId: entry.sourceId,
        title: entry.title,
        subtitle: entry.subtitle,
        streamUrl: entry.streamUrl,
        formatHint: entry.formatHint,
        poster: entry.image,
        isLive: false,
        resumePositionSeconds: resume,
      };
    },
    [filteredChannels, filteredVod, filteredSeries]
  );

  const playMedia = useCallback(
    (target: PlaybackTarget) => {
      let nextTarget = target;

      if (target.drm === undefined) {
        const drm = findDrmForTarget(target);
        if (drm && drm.length > 0) nextTarget = { ...nextTarget, drm };
      }

      // Check for saved resume position if VOD or Episode
      if (!target.isLive && target.resumePositionSeconds === undefined) {
        const existing = history.find((h) => h.itemId === target.id && h.kind === target.kind);
        if (existing && existing.positionSeconds > 5 && existing.durationSeconds > 30) {
          if (existing.positionSeconds < existing.durationSeconds * 0.94) {
            nextTarget = { ...nextTarget, resumePositionSeconds: existing.positionSeconds };
          }
        }
      }
      const request = ++playRequestRef.current;

      // Enforce the parental lock for every entry point (rails, search, favourites, history, next/previous).
      if (!parentalUnlocked) {
        const channel = target.kind === 'channel' ? channels.find((c) => c.id === target.id) : undefined;
        const listed =
          channel ??
          (target.kind === 'vod' ? vod.find((v) => v.id === target.id) : undefined) ??
          (target.seriesId ? series.find((x) => x.id === target.seriesId) : undefined);
        const locked = channel ? Boolean(settingsRef.current.parentalPinHash) && isChannelLocked(channel) : false;
        if (locked || isAgeRestricted(listed ?? {}) || isAgeRestricted({ title: target.title })) {
          setPendingPlay(target);
          nativePlayerError('This is locked. Press Back to unlock it.');
          return;
        }
      }
      setPendingPlay(null);

      if (target.kind !== 'camera') {
        void recordPlaybackProgress(nextTarget, nextTarget.resumePositionSeconds || 0, 0);
      }

      if (!streamNeedsResolution(nextTarget.streamUrl)) {
        setActivePlayback(nextTarget);
        return;
      }

      // Provider credentials are filled in only now, in memory, never in stored catalog data.
      void resolveStreamUrl(nextTarget.streamUrl, nextTarget.sourceId, sources)
        .then((url) => {
          if (request === playRequestRef.current) setActivePlayback({ ...nextTarget, streamUrl: url, originalUrl: nextTarget.streamUrl });
        })
        .catch((err: unknown) => {
          if (request !== playRequestRef.current) return;
          setActivePlayback({
            ...nextTarget,
            preflightError: err instanceof Error ? err.message : 'Could not prepare this stream.',
          });
        });
    },
    [history, recordPlaybackProgress, findDrmForTarget, sources, channels, vod, series, parentalUnlocked, isChannelLocked]
  );

  useEffect(() => {
    if (parentalUnlocked && pendingPlay) playMedia(pendingPlay);
  }, [parentalUnlocked, pendingPlay, playMedia]);

  const closePlayer = useCallback(() => {
    playRequestRef.current++;
    setActivePlayback(null);
  }, []);

  const cacheSeriesSeasons = useCallback(
    async (seriesId: string, seasons: Season[]) => {
      const current = series.find((s) => s.id === seriesId);
      if (!current) return;
      const updated: SeriesItem = { ...current, seasons };
      setSeries((prev) => prev.map((s) => (s.id === seriesId ? updated : s)));
      await localDb.saveSeriesItem(updated).catch(() => {});
    },
    [series]
  );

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
      options?: { plainSecret?: string; rawPlaylistText?: string; rawXmltvText?: string; syncAfterSave?: boolean; rememberOnDevice?: boolean }
    ) => {
      let prepared = { ...source };
      let secretWarning: string | undefined;
      const previous = sources.find((s) => s.id === prepared.id);
      const repointed = Boolean(
        previous && (previous.url !== prepared.url || previous.username !== prepared.username || previous.macAddress !== prepared.macAddress)
      );
      if (prepared.type === 'stalker') {
        // A new source, or a new MAC, is a box the portal has not been told any generated ID for.
        prepared.stalkerGeneratedIds =
          !previous
            ? prepared.stalkerGeneratedIds ?? false
            : previous.macAddress === prepared.macAddress
              ? previous.stalkerGeneratedIds ?? Boolean(previous.lastSyncedAt)
              : false;
      }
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
          secretWarning = 'The vault is locked, so this password was kept for this session only. Unlock the vault in Settings and save again to store it encrypted.';
        }
        // Without a vault the password stays on this device, sealed with a key that cannot be exported,
        // so nobody has to sign in again on the next visit.
        if ((options.rememberOnDevice || !settings.vaultEnabled) && !prepared.hasEncryptedSecret && credentialVault.isWebCryptoAvailable()) {
          prepared.deviceSecret = await sealForDevice(options.plainSecret);
          secretWarning = undefined;
        } else {
          delete prepared.deviceSecret;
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
          const outcome = await trackSync(refreshSourceData(prepared, {
            overrideSecret: options?.plainSecret,
            rawPlaylistText: options?.rawPlaylistText,
            rawXmltvText: options?.rawXmltvText,
            replaceAll: repointed,
          }));
          await loadAllFromDb();
          return {
            ok: true,
            message: outcome.source.status.message || 'Source synced successfully.',
            warnings: secretWarning ? [secretWarning, ...outcome.warnings] : outcome.warnings,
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
      return { ok: true, message: 'Source saved.', warnings: secretWarning ? [secretWarning] : undefined };
    },
    [sources, settings.vaultEnabled, loadAllFromDb]
  );

  const deleteSource = useCallback(
    async (sourceId: string) => {
      const target = sources.find((s) => s.id === sourceId);
      await localDb.deleteSourceAndCatalog(sourceId);

      // Leave nothing behind: stored credentials, and favourites/history that point at removed items.
      if (target?.secretRefId) {
        credentialVault.clearSessionSecret(target.secretRefId);
        await localDb.deleteVaultSecret(target.secretRefId).catch(() => {});
      }
      await Promise.all([
        ...favorites.filter((f) => f.sourceId === sourceId).map((f) => localDb.deleteFavorite(f.id)),
        ...history.filter((h) => h.sourceId === sourceId).map((h) => localDb.deleteHistory(h.id)),
      ]).catch(() => {});

      if (settingsRef.current.activeSourceFilterId === sourceId) {
        await updateSettings({ activeSourceFilterId: 'all' });
      }
      await loadAllFromDb();
    },
    [sources, favorites, history, updateSettings, loadAllFromDb]
  );

  const toggleSourceEnabled = useCallback(
    async (sourceId: string) => {
      const target = sources.find((s) => s.id === sourceId);
      if (!target) return;
      await localDb.saveSource({ ...target, enabled: !target.enabled });
      await refreshSources();
    },
    [sources, refreshSources]
  );

  const setDefaultSource = useCallback(
    async (sourceId: string) => {
      for (const s of sources) {
        if (s.id === sourceId || s.isDefault) {
          await localDb.saveSource({ ...s, isDefault: s.id === sourceId });
        }
      }
      await refreshSources();
    },
    [sources, refreshSources]
  );

  const syncSource = useCallback(
    async (sourceId: string) => {
      const target = sources.find((s) => s.id === sourceId);
      if (!target) return { ok: false, message: 'Source not found.' };
      try {
        const outcome = await trackSync(refreshSourceData(target));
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

  // Keep saved catalogues current while the app is open. Quiet on failure: what is saved stays usable,
  // and nothing runs during playback because many accounts allow only one connection.
  const refreshAttempts = useRef(new Map<string, number>());
  const refreshing = useRef(false);
  useEffect(() => {
    if (activePlayback) return;
    const run = async () => {
      if (refreshing.current || document.visibilityState === 'hidden' || navigator.onLine === false) return;
      refreshing.current = true;
      try {
        for (const source of dueSources(sources, refreshAttempts.current)) {
          refreshAttempts.current.set(source.id, Date.now());
          try {
            await trackSync(refreshSourceData(source));
            await loadAllFromDb();
          } catch {
            // A locked vault or an offline provider: try again later.
          }
        }
      } finally {
        refreshing.current = false;
      }
    };
    const start = window.setTimeout(() => void run(), 5_000);
    const timer = window.setInterval(() => void run(), 5 * 60 * 1000);
    // Coming back to the app checks at once rather than waiting for the timer.
    const onShow = () => void run();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      window.clearTimeout(start);
      window.clearInterval(timer);
    };
  }, [sources, activePlayback, loadAllFromDb]);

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
      await refreshSources();
      return res;
    },
    [sources, refreshSources]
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
      await refreshCameras();
    },
    [settings.vaultEnabled, refreshCameras]
  );

  const deleteCamera = useCallback(
    async (cameraId: string) => {
      await localDb.deleteCamera(cameraId);
      await refreshCameras();
    },
    [refreshCameras]
  );

  const reorderCameras = useCallback(
    async (orderedIds: string[]) => {
      const map = new Map(cameras.map((c) => [c.id, c]));
      const next: CameraSource[] = [];
      for (const id of orderedIds) {
        const cam = map.get(id);
        if (cam) next.push(cam);
      }
      // Cameras missing from the list (e.g. a filtered view) keep their relative order at the end.
      for (const cam of cameras) {
        if (!orderedIds.includes(cam.id)) next.push(cam);
      }
      const reordered = next.map((cam, i) => ({ ...cam, order: i }));
      setCameras(reordered);
      await Promise.all(reordered.map((cam) => localDb.saveCamera(cam)));
    },
    [cameras]
  );

  const saveProfile = useCallback(
    async (profile: UserProfile) => {
      await localDb.saveProfile(profile);
      await refreshProfiles();
    },
    [refreshProfiles]
  );

  const deleteProfile = useCallback(
    async (profileId: string) => {
      if (profileId === 'profile_default') return;
      await localDb.deleteProfile(profileId);
      if (settingsRef.current.activeProfileId === profileId) {
        await updateSettings({ activeProfileId: 'profile_default' });
      }
      await refreshProfiles();
    },
    [updateSettings, refreshProfiles]
  );

  const resetAllAppData = useCallback(async () => {
    lockVault();
    await localDb.clearAllData();
    window.dispatchEvent(new Event('tvmate:reset'));
    await loadAllFromDb();
  }, [loadAllFromDb, lockVault]);

  const value = useMemo<AppContextValue>(() => ({
    ready,
    section,
    setSection,
    capabilities,
    navPlan,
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
    isSyncing: syncCount > 0,
    resolveHistoryTarget,
    closePlayer,
    cacheSeriesSeasons,
    selectedVod,
    setSelectedVod,
    selectedSeries,
    setSelectedSeries,
    searchOpen,
    setSearchOpen,
    parentalUnlocked,
    verifyParentalPin,
    lockParental,
    unlockParental,
    pendingPlay,
    cancelPendingPlay,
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
    resetAllAppData,
    vaultUnlocked,
    unlockVault,
    lockVault,
  }), [
    ready, section, sources, filteredChannels, filteredVod, filteredSeries, filteredEpg, cameras, favorites,
    capabilities, navPlan, syncCount, history, profiles, settings, activePlayback, playMedia, resolveHistoryTarget, closePlayer, cacheSeriesSeasons, selectedVod,
    selectedSeries, searchOpen, parentalUnlocked, verifyParentalPin, lockParental, unlockParental, pendingPlay, cancelPendingPlay,
    setParentalPin, updateSettings, toggleFavorite, isFavorite, recordPlaybackProgress, clearWatchHistory,
    saveSource, deleteSource, toggleSourceEnabled, setDefaultSource, syncSource, testSource, saveCamera,
    deleteCamera, reorderCameras, saveProfile, deleteProfile, resetAllAppData,
    vaultUnlocked, unlockVault, lockVault,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
