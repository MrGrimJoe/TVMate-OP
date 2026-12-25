import { Heart, History, Lock, MoreHorizontal } from 'lucide-react';
import React from 'react';
import { channelNumberLabel } from '../../media/channels';
import type { Channel, EpgProgram } from '../../types/media';
import { MediaArtwork } from '../ui/MediaArtwork';

interface Props {
  channel: Channel;
  /** True when any channel in the list has a logo, so rows without one keep the same alignment. */
  showLogo: boolean;
  now?: EpgProgram;
  progress?: number;
  showGroup: boolean;
  favorite: boolean;
  locked: boolean;
  /** The provider keeps earlier programmes for this channel. */
  catchup: boolean;
  selected: boolean;
  onActivate: (ch: Channel) => void;
  onOpen: (ch: Channel) => void;
  onMore: (ch: Channel) => void;
}

/**
 * One line per channel. Everything except the name appears only when the source provided it:
 * logo, number, the programme on now, and the favourite / lock markers.
 */
export const ChannelRow = React.memo(function ChannelRow({
  channel,
  showLogo,
  now,
  progress,
  showGroup,
  favorite,
  locked,
  catchup,
  selected,
  onActivate,
  onOpen,
  onMore,
}: Props) {
  const number = channelNumberLabel(channel);
  const secondary = now ? now.title : showGroup ? channel.group : undefined;

  return (
    <div
      // Fixed height: the list is windowed, so every row must be exactly one row tall.
      className={`group relative flex h-[53px] items-center border-b border-white/[0.06] ${
        selected ? 'bg-hover' : 'hover:bg-white/[0.03]'
      }`}
    >
      <button
        type="button"
        data-nav-focusable="true"
        aria-current={selected ? 'true' : undefined}
        onClick={() => onActivate(channel)}
        onDoubleClick={() => onOpen(channel)}
        className="flex h-full min-w-0 flex-1 items-center gap-3 py-1 pl-3 pr-1 text-left"
      >
        {showLogo && (
          <MediaArtwork src={channel.logo} alt="" kind="logo" className="h-9 w-9 shrink-0 rounded-md bg-elevated" />
        )}
        {number && <span className="w-8 shrink-0 text-right text-xs tabular-nums text-label-3">{number}</span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-label">{channel.name}</span>
          {secondary && <span className="block truncate text-xs text-label-2">{secondary}</span>}
          {now && progress !== undefined && (
            <span className="mt-1 block h-0.5 w-full overflow-hidden rounded bg-white/10" aria-hidden="true">
              <span className="block h-full bg-accent-text" style={{ width: `${progress}%` }} />
            </span>
          )}
        </span>
        {favorite && <Heart className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" aria-label="Favorite" />}
        {catchup && <History className="h-3.5 w-3.5 shrink-0 text-label-3" aria-label="Catch-up supported" />}
        {locked && <Lock className="h-3.5 w-3.5 shrink-0 text-label-3" aria-label="Locked" />}
      </button>

      {/* One control instead of three: always there on touch, on hover or focus with a mouse. */}
      <button
        type="button"
        onClick={() => onMore(channel)}
        aria-label={`Options for ${channel.name}`}
        className="mr-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-label-2 hover:bg-white/5 hover:text-label pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
    </div>
  );
});
