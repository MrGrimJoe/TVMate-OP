export type AppSection =
  | 'home'
  | 'live'
  | 'vod'
  | 'series'
  | 'cameras'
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
  | 'm3u_playlist'
  | 'xmltv'
  | 'unknown';

export type AspectRatioMode = 'fit' | 'fill' | 'cover' | '16:9' | '4:3' | '21:9';

export interface UserProfile {
  id: string;
  name: string;
  isKidSafe: boolean;
  createdAt: number;
}

export interface SourceConnectionStatus {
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
  isSamplePack?: boolean;
  url?: string;
  username?: string;
  macAddress?: string;
  xmltvUrl?: string;
  hasEncryptedSecret?: boolean;
  secretRefId?: string;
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
  number: number;
  name: string;
  streamUrl: string;
  formatHint?: MediaFormat;
  logo?: string;
  group: string;
  epgId?: string;
  supportsCatchup?: boolean;
  catchupDays?: number;
  catchupTemplate?: string;
  isSample?: boolean;
  locked?: boolean;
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
  isSample?: boolean;
  locked?: boolean;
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
}

export interface Season {
  seasonNumber: number;
  title: string;
  episodes: Episode[];
}

export interface SeriesItem {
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
  isSample?: boolean;
}

export type CameraConnectionType = 'hls' | 'webrtc' | 'mjpeg' | 'rtsp_gateway';

export interface CameraSource {
  id: string;
  name: string;
  address: string;
  connectionType: CameraConnectionType;
  gatewayUrl?: string;
  username?: string;
  hasEncryptedSecret?: boolean;
  secretRefId?: string;
  description?: string;
  previewImage?: string;
  favorite: boolean;
  order: number;
  status: 'idle' | 'connecting' | 'live' | 'error' | 'gateway_required';
  statusMessage?: string;
  isSample?: boolean;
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
  isSample?: boolean;
}

export interface AppSettings {
  activeProfileId: string;
  activeSourceFilterId: string;
  parentalPinHash?: string;
  lockedGroups: string[];
  lockedChannelIds: string[];
  hiddenGroups: string[];
  defaultAspectRatio: AspectRatioMode;
  defaultPlaybackSpeed: number;
  autoReconnect: boolean;
  preferLowLatencyHls: boolean;
  cameraDefaultLayout: 1 | 2 | 4 | 9 | 16;
  showSamplePack: boolean;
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
  drmSystem?: string;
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
