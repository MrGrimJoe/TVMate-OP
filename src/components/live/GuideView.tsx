import { More } from '../ui/Rows';
import React, { useMemo, useState } from 'react';
import { canCatchUp, catchupUrlFor } from '../../catchup/catchup';
import { useApp } from '../../context/AppContext';
import { channelTarget } from '../../media/channels';
import { addSchedule, removeSchedule, useSchedules } from '../../recording/schedule';
import type { Channel, EpgProgram } from '../../types/media';

const PX_PER_MIN = 5;
const WINDOW_MS = 4 * 3_600_000;
const PAGE = 30;
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Grid guide: OK on a programme plays it live, replays it (catch-up) or schedules a recording. */
export const GuideView: React.FC = () => {
  const { channels: filteredChannels, epg: filteredEpg, playMedia } = useApp();
  const schedules = useSchedules();
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const now = Date.now();
  const from = Math.floor(now / 1_800_000) * 1_800_000 - 1_800_000 + offset;
  const to = from + WINDOW_MS;

  const byChannel = useMemo(() => {
    const map = new Map<string, EpgProgram[]>();
    for (const p of filteredEpg) map.set(p.channelEpgId, [...(map.get(p.channelEpgId) ?? []), p]);
    map.forEach((list) => list.sort((a, b) => a.start - b.start));
    return map;
  }, [filteredEpg]);
  const channels = useMemo(() => filteredChannels.filter((c) => c.epgId && byChannel.has(c.epgId)), [filteredChannels, byChannel]);

  const open = (ch: Channel, p: EpgProgram) => {
    if (p.start <= now && p.end > now) return playMedia(channelTarget(ch));
    if (p.end <= now) {
      const url = catchupUrlFor(ch, p, now);
      if (url) playMedia({ ...channelTarget(ch), title: `${ch.name}: ${p.title}`, subtitle: 'Catch-up', streamUrl: url, isLive: false });
      return;
    }
    const existing = schedules.find((s) => s.channelId === ch.id && s.start === p.start);
    if (existing) removeSchedule(existing.id);
    else if (!ch.locked && !ch.drm?.length) addSchedule({ channelId: ch.id, title: p.title, start: p.start, end: p.end });
  };

  const button = 'rounded-lg border border-current/20 px-3 py-1.5 text-sm';
  return (
    <section className="space-y-3 p-4 lg:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto sr-only">TV Guide</h1>
        <button className={button} onClick={() => setOffset((o) => o - 3 * 3_600_000)}>Earlier</button>
        <button className={button} onClick={() => setOffset(0)}>Now</button>
        <button className={button} onClick={() => setOffset((o) => o + 3 * 3_600_000)}>Later</button>
      </div>
      <p className="text-sm opacity-70">
        {new Date(from).toLocaleDateString()} {clock(from)} to {clock(to)}. Select a future programme to schedule a recording; the app must stay open.
      </p>
      {channels.length === 0 && <p>No guide data yet. Add a source that provides an EPG.</p>}
      <div className="overflow-x-auto">
        {channels.slice(0, limit).map((ch) => (
          <div key={ch.id} className="flex items-stretch gap-2 py-0.5">
            <div className="sticky left-0 z-10 w-36 shrink-0 truncate rounded-lg bg-neutral-900 p-2 text-sm text-white">{ch.name}</div>
            <div className="relative h-14 shrink-0" style={{ width: (WINDOW_MS / 60_000) * PX_PER_MIN }}>
              {byChannel.get(ch.epgId!)!.filter((p) => p.end > from && p.start < to).map((p) => {
                const left = ((Math.max(p.start, from) - from) / 60_000) * PX_PER_MIN;
                const width = ((Math.min(p.end, to) - Math.max(p.start, from)) / 60_000) * PX_PER_MIN;
                const replay = p.end <= now && canCatchUp(ch) && catchupUrlFor(ch, p, now);
                const booked = schedules.some((s) => s.channelId === ch.id && s.start === p.start);
                return (
                  <button
                    key={p.id}
                    onClick={() => open(ch, p)}
                    title={`${p.title} ${clock(p.start)}-${clock(p.end)}`}
                    className={`absolute inset-y-0 overflow-hidden rounded-lg border border-current/20 px-2 text-left text-sm ${p.start <= now && p.end > now ? 'bg-current/10 font-medium' : ''} ${p.end <= now && !replay ? 'opacity-40' : ''}`}
                    style={{ left, width: Math.max(width - 2, 8) }}
                  >
                    <span className="block truncate">{booked ? '● ' : replay ? '↺ ' : ''}{p.title}</span>
                    <span className="block truncate text-xs opacity-60">{clock(p.start)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {channels.length > limit && <More onSee={() => setLimit((l) => l + PAGE)} />}
      {channels.length > limit && <button className={button} onClick={() => setLimit((l) => l + PAGE)}>More channels</button>}
    </section>
  );
};
