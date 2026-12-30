import type { EpgProgram, MediaSource } from '../types/media';

/** Shifts programme times by each source's correction, for guides that run hours early or late. */
export function applyGuideOffsets(epg: EpgProgram[], sources: MediaSource[]): EpgProgram[] {
  const by = new Map<string, number>();
  for (const s of sources) {
    const hours = s.config?.epgTimeOffsetHours;
    if (hours) by.set(s.id, hours * 3_600_000);
  }
  if (!by.size) return epg;
  return epg.map((p) => {
    const ms = by.get(p.sourceId);
    return ms ? { ...p, start: p.start + ms, end: p.end + ms } : p;
  });
}
