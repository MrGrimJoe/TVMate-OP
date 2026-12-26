import type { Channel, EpgProgram } from '../types/media';
import { m3uCatchupUrl } from './templates';

/**
 * Catch-up TV for Xtream providers: past programmes replayed through the provider's timeshift address,
 *   /live/USER/PASS/ID.m3u8  ->  /timeshift/USER/PASS/MINUTES/YYYY-MM-DD:HH-mm/ID.m3u8
 * The start time is written in the viewer's local time. Providers that expect their own server time zone will
 * be off by the difference; see docs/GUIDE for the note.
 */
const pad = (n: number) => String(n).padStart(2, '0');

export function timeshiftStamp(startMs: number): string {
  const d = new Date(startMs);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}:${pad(d.getHours())}-${pad(d.getMinutes())}`;
}

export function xtreamTimeshiftUrl(liveUrl: string, startMs: number, durationMinutes: number): string | null {
  const m = /^(.*)\/live\/([^/]+)\/([^/]+)\/([^/?#]+?)(\.[A-Za-z0-9]+)?(\?.*)?$/.exec(liveUrl);
  if (!m || !Number.isFinite(startMs) || durationMinutes <= 0) return null;
  const [, base, user, pass, id, ext = '', query = ''] = m;
  return `${base}/timeshift/${user}/${pass}/${Math.ceil(durationMinutes)}/${timeshiftStamp(startMs)}/${id}${ext}${query}`;
}

/** Xtream reports archive length in days on most panels and in hours on some; nobody keeps a month of hours. */
export function archiveDays(raw: number | undefined): number | undefined {
  if (!raw || raw <= 0) return undefined;
  return raw > 31 ? Math.max(1, Math.round(raw / 24)) : Math.round(raw);
}

type CatchupChannel = Pick<Channel, 'supportsCatchup' | 'streamUrl' | 'catchupMode' | 'catchupTemplate'>;
const XTREAM_MODES = [undefined, 'xc'];

export function canCatchUp(channel: CatchupChannel): boolean {
  if (!channel.supportsCatchup) return false;
  if (!XTREAM_MODES.includes(channel.catchupMode)) return m3uCatchupUrl(channel.streamUrl, channel.catchupMode!, channel.catchupTemplate, 0, 60_000, 120_000) !== null;
  return /\/live\/[^/]+\/[^/]+\/[^/]+/.test(channel.streamUrl);
}

/** Programmes that have finished, are inside the archive window, and are newest first. */
export function pastPrograms(list: readonly EpgProgram[], channel: Pick<Channel, 'catchupDays'>, now: number, limit = 12): EpgProgram[] {
  const days = channel.catchupDays ?? 1;
  const earliest = now - days * 86_400_000;
  return list
    .filter((p) => p.end <= now && p.start >= earliest)
    .sort((a, b) => b.start - a.start)
    .slice(0, limit);
}

export function catchupUrlFor(channel: CatchupChannel & Pick<Channel, 'catchupDays'>, program: Pick<EpgProgram, 'start' | 'end'>, now = Date.now()): string | null {
  if (!canCatchUp(channel)) return null;
  const earliest = now - (channel.catchupDays ?? 1) * 86_400_000;
  if (program.end > now || program.start < earliest) return null;
  if (!XTREAM_MODES.includes(channel.catchupMode)) {
    return m3uCatchupUrl(channel.streamUrl, channel.catchupMode!, channel.catchupTemplate, program.start, program.end, now);
  }
  return xtreamTimeshiftUrl(channel.streamUrl, program.start, (program.end - program.start) / 60_000);
}
