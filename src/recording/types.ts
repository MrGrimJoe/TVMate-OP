export type SessionStatus = 'recording' | 'stopped' | 'failed';

export interface RecordingSession {
  id: string;
  title: string;
  sourceKind: 'camera' | 'channel' | 'direct';
  /** Camera id or channel id when the source is saved in the app. */
  sourceId?: string;
  /** What to show for the source: the camera name or a redacted address. Never holds a login. */
  sourceLabel: string;
  startedAt: number;
  endedAt?: number;
  status: SessionStatus;
  segmentSeconds: number;
  mimeType: string;
  segmentCount: number;
  bytesTotal: number;
  /** Whether this session sends segments to Google Drive. Fixed when the session starts. */
  toDrive: boolean;
  lastError?: string;
}

/**
 * pending   waiting for the next batch
 * uploading in flight
 * uploaded  in Drive (the local copy may have been removed)
 * failed    gave up after repeated errors; retry by hand
 * local     recorded without Drive; kept on this device only
 */
export type SegmentStatus = 'pending' | 'uploading' | 'uploaded' | 'failed' | 'local';

export interface RecordingSegment {
  id: string;
  sessionId: string;
  index: number;
  startedAt: number;
  endedAt: number;
  bytes: number;
  mimeType: string;
  status: SegmentStatus;
  attempts: number;
  nextAttemptAt?: number;
  lastError?: string;
  driveFileId?: string;
  uploadedAt?: number;
  /** The video data was deleted from this device after upload. */
  blobRemoved?: boolean;
}

export type LogLevel = 'info' | 'warn' | 'error';

export interface RecordingLogEntry {
  id: string;
  at: number;
  level: LogLevel;
  /** Stable machine-readable event name, e.g. `segment_uploaded`. */
  code: string;
  message: string;
  sessionId?: string;
  segmentId?: string;
}

export interface RecordingSettings {
  segmentSeconds: number;
  /** Upload when this many segments are waiting... */
  batchSize: number;
  /** ...or when the oldest has waited this long, whichever comes first. */
  maxWaitSeconds: number;
  keepLocalCopies: boolean;
  /** Stop recording when segments waiting on this device add up to more than this. */
  localLimitMb: number;
  videoBitsPerSecond: number;
  driveClientId: string;
  driveFolderName: string;
}

export const DEFAULT_RECORDING_SETTINGS: RecordingSettings = {
  segmentSeconds: 60,
  batchSize: 5,
  maxWaitSeconds: 300,
  keepLocalCopies: false,
  localLimitMb: 1024,
  videoBitsPerSecond: 1_500_000,
  driveClientId: '',
  driveFolderName: 'TVmate Recordings',
};

export const SEGMENT_SECONDS_OPTIONS = [30, 60, 120, 300] as const;
