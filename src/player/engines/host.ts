import type * as DashJs from 'dashjs';
import type Hls from 'hls.js';
import type { PlaybackSnapshot } from '../PlaybackEngine';

/**
 * What the HLS and DASH loaders may ask of the engine that owns them. Keeping this surface small is what
 * lets each format live in its own file and be tested with a stand-in host.
 */
export interface EngineHost {
  readonly snapshot: PlaybackSnapshot;
  readonly videoEl: HTMLVideoElement | null;
  readonly preferLowLatency: boolean;
  readonly drmLabel: string | undefined;
  /** False once a newer load has started or the engine was destroyed: stale async work must stop. */
  isCurrent(token: number): boolean;
  emit(patch: Partial<PlaybackSnapshot>): void;
  fail(reason: string, opts?: { retriable?: boolean }): void;
  externalSubtitleKeys(): string[];
  /** Counts a decode-recovery attempt; false once the limit is reached. */
  allowHlsMediaRecovery(): boolean;
  setHls(hls: Hls): void;
  setDash(player: DashJs.MediaPlayerClass): void;
}
