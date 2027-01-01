export type AppSection =
  | 'home'
  | 'live'
  | 'vod'
  | 'series'
  | 'guide'
  | 'cameras'
  | 'camera-setup'
  | 'recordings'
  | 'add'
  | 'favorites'
  | 'sources'
  | 'settings';

export type SourceType =
  | 'xtream'
  | 'stalker'
  | 'm3u'
  | 'xmltv'
  | 'direct'
  | 'camera'
  | 'token';

export type MediaFormat =
  | 'hls'
  | 'dash'
  | 'mp4'
  | 'webm'
  | 'mp3'
  | 'aac'
  | 'wav'
  | 'webrtc'
  | 'mjpeg'
  | 'rtsp'
  | 'rtp'
  | 'udp'
  | 'rtmp'
  | 'srt'
  | 'mpegts'
  | 'flv'
  | 'mkv'
  | 'opus'
  | 'flac'
  | 'snapshot'
  | 'embed'
  | 'm3u_playlist'
  | 'pls_playlist'
  | 'xspf_playlist'
  | 'asx_playlist'
  | 'xmltv'
  | 'unknown';

export type AspectRatioMode = 'fit' | 'fill' | 'cover' | '16:9' | '4:3' | '21:9';

export type DrmSystem = 'widevine' | 'playready' | 'fairplay' | 'clearkey';

/**
 * Encrypted Media Extensions (EME) configuration for one key system.
 * The license server and any credentials always come from the user or their
 * provider. TVMate never ships keys, license servers or bypass logic.
 */
export interface DrmConfig {
  system: DrmSystem;
  /** License server endpoint (Widevine, PlayReady, FairPlay). */
  licenseServerUrl?: string;
  /** Extra HTTP headers for license requests (may carry tokens, so never logged or stored in history). */
  licenseHeaders?: Record<string, string>;
  /** FairPlay application certificate URL. */
  certificateUrl?: string;
  /** ClearKey pairs: 32-char hex key ID -> 32-char hex key. */
  clearKeys?: Record<string, string>;
}

export interface UserProfile {
  id: string;
  name: string;
  isKidSafe: boolean;
  createdAt: number;
}

export interface SourceConnectionStatus {
  /** Some section did not load or was kept from before. */
  partial?: boolean;
  state: 'connected' | 'disconnected' | 'error' | 'testing' | 'idle';
  message?: string;
  checkedAt?: number;
}

export interface MediaSource {
  id: string;
  name: string;
  type: SourceType;
  enabled: boolean;
  isDefault: boolean;
  profileIds: string[];
  url?: string;
  username?: string;
  macAddress?: string;
  stalkerDeviceId?: string;
  stalkerSerial?: string;
  /** Stalker only: send device IDs generated from the MAC (sources synced by earlier versions). */
  stalkerGeneratedIds?: boolean;
  xmltvUrl?: string;
  hasEncryptedSecret?: boolean;
  secretRefId?: string;
  /** The password sealed with a key that never leaves this device (TV logged in from a phone). */
  deviceSecret?: import('../security/deviceSecret').DeviceSecret;
  /** Set when this source was delivered by a provider invitation; links it to its provider connection. */
  providerConnectionId?: string;
  status: SourceConnectionStatus;
  lastSyncedAt?: number;
  itemCounts?: {
    live: number;
    vod: number;
    series: number;
    epg: number;
  };
  config?: {
    epgTimeOffsetHours?: number;
    userAgentHint?: string;
    preferHlsOutput?: boolean;
  };
}

export interface Channel {
  id: string;
  sourceId: string;
  /** Position in the channel list. Only a real channel number when `numberFromSource` is true. */
  number: number;
  /** Position within the source, so the provider's own order survives storage. */
  order?: number;
  /** True when the provider assigned this number (for example tvg-chno). Numbers are shown only then. */
  numberFromSource?: boolean;
  name: string;
  streamUrl: string;
  formatHint?: MediaFormat;
  logo?: string;
  group: string;
  epgId?: string;
  supportsCatchup?: boolean;
  catchupDays?: number;
  catchupTemplate?: string;
  /** M3U `catchup` attribute, such as "shift" or "append". */
  catchupMode?: string;
  drm?: DrmConfig[];
  locked?: boolean;
  /** The provider marks it as adult. */
  adult?: boolean;
}

export interface EpgProgram {
  id: string;
  sourceId: string;
  channelEpgId: string;
  title: string;
  description?: string;
  category?: string;
  start: number;
  end: number;
}

export interface VodItem {
  id: string;
  sourceId: string;
  title: string;
  streamUrl: string;
  formatHint?: MediaFormat;
  poster?: string;
  backdrop?: string;
  description?: string;
  year?: string;
  genre?: string;
  category: string;
  runtimeMinutes?: number;
  rating?: string;
  addedAt?: number;
  drm?: DrmConfig[];
  locked?: boolean;
  /** The provider marks it as adult. */
  adult?: boolean;
}

export interface Episode {
  id: string;
  episodeNumber: number;
  seasonNumber: number;
  title: string;
  description?: string;
  thumbnail?: string;
  streamUrl: string;
  formatHint?: MediaFormat;
  runtimeMinutes?: number;
  drm?: DrmConfig[];
}

export interface Season {
  seasonNumber: number;
  title: string;
  episodes: Episode[];
}

export interface SeriesItem {
  adult?: boolean;
  id: string;
  sourceId: string;
  title: string;
  poster?: string;
  backdrop?: string;
  description?: string;
  year?: string;
  genre?: string;
  category: string;
  rating?: string;
  seasons: Season[];
}

export type CameraConnectionType = 'hls' | 'webrtc' | 'mjpeg' | 'snapshot' | 'mpegts' | 'rtsp_gateway';

export interface CameraSource {
  id: string;
  name: string;
  address: string;
  connectionType: CameraConnectionType;
  gatewayUrl?: string;
  /** Seconds between pictures for snapshot cameras. */
  snapshotSeconds?: number;
  username?: string;
  hasEncryptedSecret?: boolean;
  secretRefId?: string;
  description?: string;
  previewImage?: string;
  favorite: boolean;
  order: number;
  status: 'idle' | 'connecting' | 'live' | 'error' | 'gateway_required';
  statusMessage?: string;
}

export interface FavoriteItem {
  id: string;
  itemId: string;
  kind: 'channel' | 'vod' | 'series' | 'camera';
  sourceId: string;
  title: string;
  subtitle?: string;
  image?: string;
  addedAt: number;
}

export interface HistoryEntry {
  id: string;
  itemId: string;
  kind: 'channel' | 'vod' | 'episode' | 'direct';
  sourceId: string;
  title: string;
  subtitle?: string;
  image?: string;
  streamUrl: string;
  formatHint?: MediaFormat;
  positionSeconds: number;
  durationSeconds: number;
  /** True when the item needs DRM configuration that is deliberately not stored in history. */
  hasDrm?: boolean;
  updatedAt: number;
  seriesId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
}

export interface PlaybackTarget {
  id: string;
  kind: 'channel' | 'vod' | 'episode' | 'direct' | 'camera';
  sourceId: string;
  title: string;
  subtitle?: string;
  /** The stored address, when streamUrl is a short-lived one resolved from it. */
  originalUrl?: string;
  streamUrl: string;
  formatHint?: MediaFormat;
  poster?: string;
  isLive: boolean;
  supportsTimeshift?: boolean;
  epgId?: string;
  channelNumber?: number;
  seriesId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  resumePositionSeconds?: number;
  gatewayUrl?: string;
  drm?: DrmConfig[];
  /** Set when something prevented the stream URL from being prepared (e.g. a locked vault). Shown by the player. */
  preflightError?: string;
}

export type ThemeSetting = 'dark' | 'light' | 'system';

export interface AppSettings {
  activeProfileId: string;
  /** Appearance. Dark unless the person changes it. */
  theme?: ThemeSetting;
  activeSourceFilterId: string;
  parentalPinHash?: string;
  lockedGroups: string[];
  lockedChannelIds: string[];
  hiddenGroups: string[];
  /** Which Home widgets to show and in what order. Unset means the defaults. */
  homeWidgets?: { order: string[]; hidden: string[] };
  /** 'recede' is an experimental look where chrome fades into the background. */
  appearance: 'standard' | 'recede';
  defaultAspectRatio: AspectRatioMode;
  /** In full screen, cover the whole screen instead of showing bars. On unless turned off. */
  fillFullScreen?: boolean;
  defaultPlaybackSpeed: number;
  autoReconnect: boolean;
  preferLowLatencyHls: boolean;
  cameraDefaultLayout: 1 | 2 | 4 | 9 | 16;
  vaultEnabled: boolean;
}

export interface UrlClassification {
  rawUrl: string;
  sanitizedUrl: string;
  isValid: boolean;
  validationError?: string;
  likelySourceType: SourceType;
  expectedFormat: MediaFormat;
  requiresAuth: boolean;
  browserCompatible: boolean;
  requiresGateway: boolean;
  confidence: 'high' | 'medium' | 'low';
  explanation: string;
  compatibilityNotes: string[];
  hasUnknownTokenCandidate?: boolean;
}

export interface TokenParseResult {
  rawToken: string;
  providerId: string;
  recognized: boolean;
  claims?: Record<string, string>;
  error?: string;
}

export interface TokenValidationResult {
  valid: boolean;
  expiresAt?: number;
  reason?: string;
}

export interface TokenPlaybackConfig {
  headers?: Record<string, string>;
  drm?: DrmConfig[];
  preferredFormat?: MediaFormat;
  gatewayEndpoint?: string;
}

export interface TokenResolutionResult {
  resolvedUrl?: string;
  formatHint?: MediaFormat;
  metadata?: {
    title?: string;
    description?: string;
    poster?: string;
    isLive?: boolean;
  };
  playbackConfig?: TokenPlaybackConfig;
  error?: string;
}

export interface TokenAdapter {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  canHandle(input: string): boolean;
  parse(input: string): Promise<TokenParseResult>;
  validate(parsed: TokenParseResult): Promise<TokenValidationResult>;
  authenticate?(parsed: TokenParseResult, credentials?: Record<string, string>): Promise<{ authenticated: boolean; error?: string }>;
  resolveSource(parsed: TokenParseResult): Promise<TokenResolutionResult>;
  getPlaybackConfig?(parsed: TokenParseResult): Promise<TokenPlaybackConfig>;
}
