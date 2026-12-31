import { useMemo } from 'react';
import { useRecording } from '../../recording/RecordingContext';
import { useGallery } from '../../gallery/GalleryContext';

/** One thing in the grid: a file in the gallery, or a recording with all of its pieces. */
export interface Entry {
  id: string;
  name: string;
  kind: 'video' | 'image';
  at: number;
  seconds: number;
  bytes: number;
  poster?: string;
  width?: number;
  height?: number;
  recording: boolean;
  folder?: string;
  edited?: boolean;
  /** Source keys, in playing order. */
  keys: string[];
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const day = (at: number) => {
  const date = new Date(at);
  const ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};

/** Gallery files and finished recordings as one list, newest first. */
export function useEntries(): Entry[] {
  const gallery = useGallery();
  const rec = useRecording();
  return useMemo(() => {
    const files: Entry[] = gallery.items.map((i) => ({
      id: i.id, name: i.name, kind: i.kind, at: i.addedAt, seconds: i.duration, bytes: i.bytes, folder: i.folder, edited: i.edited,
      poster: i.poster, width: i.width, height: i.height, recording: false, keys: [`g:${i.id}`],
    }));
    const recordings: Entry[] = rec.sessions
      .filter((s) => s.status !== 'recording')
      .flatMap((s) => {
        // Pieces already moved to Drive are no longer on this device.
        const local = rec.segments.filter((g) => g.sessionId === s.id && !g.blobRemoved);
        if (!local.length) return [];
        return [{
          id: s.id, name: s.title, kind: 'video' as const, at: s.startedAt,
          seconds: local.reduce((n, g) => n + (g.endedAt - g.startedAt) / 1000, 0),
          bytes: local.reduce((n, g) => n + g.bytes, 0), recording: true,
          keys: local.map((g) => `r:${g.id}`),
        }];
      });
    return [...files, ...recordings].sort((a, b) => b.at - a.at);
  }, [gallery.items, rec.sessions, rec.segments]);
}
