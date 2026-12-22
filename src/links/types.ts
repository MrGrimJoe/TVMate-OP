import type { MediaFormat } from '../types/media';

/** What kind of thing a link is, in the words a person would use. */
export type LinkFamily =
  | 'stream'
  | 'audio'
  | 'playlist'
  | 'guide'
  | 'provider'
  | 'camera'
  | 'embed'
  | 'invitation'
  | 'token'
  | 'unknown';

/** What TVmate will do with it when the person confirms. */
export type LinkAction =
  | 'play'
  | 'add_camera'
  | 'embed'
  | 'import_playlist'
  | 'import_guide'
  | 'add_provider'
  | 'open_invitation'
  | 'open_token'
  | 'needs_gateway'
  | 'choose';

export type RequirementLevel = 'info' | 'warning' | 'blocker';

export interface Requirement {
  level: RequirementLevel;
  text: string;
}

export type Recordability = 'yes' | 'maybe' | 'no';

export interface CameraHint {
  presetId: string;
  brand: string;
  /** How the brand/app exposes video, so the setup screen can pre-fill the right connection type. */
  transport: 'mjpeg' | 'snapshot' | 'rtsp' | 'hls' | 'webrtc' | 'http-video' | 'cloud';
  /** Steps for getting this kind of link out of the app or device. */
  steps: string[];
}

export interface EmbedInfo {
  provider: 'youtube' | 'twitch' | 'vimeo';
  embedUrl: string;
  isLive?: boolean;
}

export interface LinkDetection {
  input: string;
  /** The address that will be used, after normalising (scheme added, host rewritten). */
  url: string;
  valid: boolean;
  error?: string;
  family: LinkFamily;
  action: LinkAction;
  format: MediaFormat;
  /** Short name of what this is, e.g. "HLS stream" or "Reolink camera". */
  title: string;
  /** One sentence on how it will open. */
  summary: string;
  /** What plays it, e.g. "hls.js", "Embedded YouTube player". */
  engine: string;
  confidence: 'high' | 'medium' | 'low';
  requirements: Requirement[];
  camera?: CameraHint;
  embed?: EmbedInfo;
  /** Set when the address was changed to reach the actual file. */
  rewrite?: { from: string; to: string; reason: string };
  recordable: Recordability;
  recordableReason: string;
  isLive: boolean;
  requiresAuth: boolean;
  /** True when the address carries a login in its path or query. */
  hasCredentials: boolean;
}
