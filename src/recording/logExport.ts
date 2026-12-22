import type { RecordingLogEntry } from './types';

const csvCell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Oldest first, one line per event, ready for a spreadsheet. */
export function logToCsv(entries: RecordingLogEntry[]): string {
  const rows = [...entries].sort((a, b) => a.at - b.at).map((e) =>
    [new Date(e.at).toISOString(), e.level, e.code, e.sessionId ?? '', e.segmentId ?? '', e.message].map(csvCell).join(',')
  );
  return ['time,level,event,session,segment,message', ...rows].join('\r\n') + '\r\n';
}

export function logToJson(entries: RecordingLogEntry[]): string {
  return JSON.stringify([...entries].sort((a, b) => a.at - b.at).map((e) => ({ ...e, time: new Date(e.at).toISOString() })), null, 2);
}
