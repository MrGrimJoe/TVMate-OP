import type { Channel, MediaSource, PlaybackTarget } from '../types/media';

/** Channels in the provider's own order: by source order, then by position inside the source. */
export function orderChannels(channels: Channel[], sources: Pick<MediaSource, 'id'>[]): Channel[] {
  const rank = new Map(sources.map((s, i) => [s.id, i]));
  return [...channels].sort((a, b) => {
    const bySource = (rank.get(a.sourceId) ?? 0) - (rank.get(b.sourceId) ?? 0);
    if (bySource !== 0) return bySource;
    return (a.order ?? a.number) - (b.order ?? b.number);
  });
}

/** The number to show next to a channel, or undefined when the source did not provide one. */
export function channelNumberLabel(ch: Pick<Channel, 'number' | 'numberFromSource'>): string | undefined {
  return ch.numberFromSource ? String(ch.number) : undefined;
}

export interface GroupSummary {
  name: string;
  count: number;
}

/** Groups in order of first appearance in the playlist (not alphabetical), with their channel counts. */
export function summariseGroups(channels: Pick<Channel, 'group'>[]): GroupSummary[] {
  const counts = new Map<string, number>();
  for (const ch of channels) counts.set(ch.group, (counts.get(ch.group) ?? 0) + 1);
  return Array.from(counts, ([name, count]) => ({ name, count }));
}

/** Case-insensitive match on name, group or (only when the source gave one) the channel number. */
export function matchesChannelQuery(ch: Channel, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (ch.name.toLowerCase().includes(q) || ch.group.toLowerCase().includes(q)) return true;
  return Boolean(ch.numberFromSource) && String(ch.number).includes(q);
}

/** A playable target for a live channel. The channel number is passed on only when the source provided one. */
export function channelTarget(ch: Channel, subtitle?: string): PlaybackTarget {
  return {
    id: ch.id,
    kind: 'channel',
    sourceId: ch.sourceId,
    title: ch.name,
    subtitle: subtitle ?? ch.group,
    streamUrl: ch.streamUrl,
    formatHint: ch.formatHint,
    poster: ch.logo,
    isLive: true,
    supportsTimeshift: ch.supportsCatchup,
    epgId: ch.epgId,
    channelNumber: ch.numberFromSource ? ch.number : undefined,
    drm: ch.drm,
  };
}
