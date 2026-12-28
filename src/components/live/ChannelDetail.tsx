import { hasNativeHost } from '../../platform/host';
import { Heart, Lock, Maximize2, Unlock, Volume2, VolumeX, X } from 'lucide-react';
import React from 'react';
import { channelNumberLabel } from '../../media/channels';
import type { PlaybackSnapshot } from '../../player/PlaybackEngine';
import type { Channel, EpgProgram } from '../../types/media';

const clock = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/**
 * Shown beside the list on wide screens, and only once a channel is selected. It carries a preview and the
 * channel's actions; the programme guide appears only if the source supplied one.
 */
export const ChannelDetail: React.FC<{
  channel: Channel;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  snapshot: PlaybackSnapshot | null;
  muted: boolean;
  onToggleMute: () => void;
  now?: EpgProgram;
  upcoming: EpgProgram[];
  /** Earlier programmes the provider has kept. Present only when the channel supports catch-up and has some. */
  catchup?: { programs: EpgProgram[]; days?: number; onWatch: (p: EpgProgram) => void };
  favorite: boolean;
  locked: boolean;
  canLock: boolean;
  onPlay: () => void;
  onFavorite: () => void;
  onLock: () => void;
  onClose: () => void;
}> = ({ channel, videoRef, snapshot, muted, onToggleMute, now, upcoming, catchup, favorite, locked, canLock, onPlay, onFavorite, onLock, onClose }) => {
  const number = channelNumberLabel(channel);
  const status = snapshot?.status;
  const message =
    status === 'failed' || status === 'unsupported' || status === 'gateway_required'
      ? status === 'gateway_required' && hasNativeHost()
        ? 'No preview for this stream. Choose Full screen to play it.'
        : snapshot?.errorMessage || 'This stream could not be played.'
      : status === 'loading' || status === 'reconnecting'
        ? 'Connecting…'
        : '';
  const btn = 'inline-flex h-10 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors';

  return (
    <aside aria-label={`${channel.name} details`} className="flex flex-col gap-4 p-4">
      <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
        <video ref={videoRef} playsInline className="h-full w-full bg-black object-contain" />
        {message && (
          <p className="absolute inset-0 flex items-center justify-center bg-black/60 px-6 text-center text-sm text-label-2">
            {message}
          </p>
        )}
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute preview' : 'Mute preview'}
          className="absolute bottom-2 right-2 flex h-10 w-10 items-center justify-center rounded-lg bg-black/60 text-label hover:bg-black/80"
        >
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
      </div>

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold text-label">
            {number && <span className="mr-2 font-normal text-label-3">{number}</span>}
            {channel.name}
          </h2>
          <p className="text-sm text-label-2">{channel.group}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close details" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-label-2 hover:bg-white/5">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onPlay} className={`${btn} bg-accent text-white hover:bg-accent-pressed`}>
          <Maximize2 className="h-4 w-4" /> Full screen
        </button>
        <button type="button" onClick={onFavorite} aria-pressed={favorite} className={`${btn} text-label-2 hover:bg-white/5 hover:text-label`}>
          <Heart className={`h-4 w-4 ${favorite ? 'fill-amber-400 text-amber-400' : ''}`} /> {favorite ? 'Favorite' : 'Add to favorites'}
        </button>
        {canLock && (
          <button type="button" onClick={onLock} aria-pressed={locked} className={`${btn} text-label-2 hover:bg-white/5 hover:text-label`}>
            {locked ? <Lock className="h-4 w-4 text-accent-text" /> : <Unlock className="h-4 w-4" />} {locked ? 'Locked' : 'Lock'}
          </button>
        )}
      </div>

      {now && (
        <section aria-label="On now">
          <p className="text-xs font-medium text-red-400">On now · {clock(now.start)} – {clock(now.end)}</p>
          <p className="mt-0.5 text-sm font-medium text-label">{now.title}</p>
          {now.description && <p className="mt-1 text-sm text-label-2">{now.description}</p>}
        </section>
      )}

      {catchup && catchup.programs.length > 0 && (
        <section aria-label="Catch-up">
          <h3 className="mb-1 text-xs font-medium text-label-3">
            Catch-up{catchup.days ? `, last ${catchup.days} day${catchup.days === 1 ? '' : 's'}` : ''}
          </h3>
          <ul className="divide-y divide-white/[0.06]">
            {catchup.programs.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate text-sm text-label">{p.title}</span>
                  <span className="block text-xs tabular-nums text-label-3">
                    {new Date(p.start).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => catchup.onWatch(p)}
                  aria-label={`Watch ${p.title} from the start`}
                  className="h-10 shrink-0 rounded-lg px-3 text-sm font-medium text-accent-text hover:bg-white/5"
                >
                  Watch
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {upcoming.length > 0 && (
        <section aria-label="Up next">
          <h3 className="mb-1 text-xs font-medium text-label-3">Up next</h3>
          <ul className="divide-y divide-white/[0.06]">
            {upcoming.map((p) => (
              <li key={p.id} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0 truncate text-sm text-label">{p.title}</span>
                <span className="shrink-0 text-xs tabular-nums text-label-3">{clock(p.start)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
};

