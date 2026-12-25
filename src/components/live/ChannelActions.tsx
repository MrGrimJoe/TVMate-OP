import { Heart, Lock, Play, Unlock, X } from 'lucide-react';
import React, { useEffect } from 'react';
import type { Channel } from '../../types/media';

export const ChannelActions: React.FC<{
  channel: Channel;
  favorite: boolean;
  locked: boolean;
  /** Locking is offered only after a parental PIN has been set. */
  canLock: boolean;
  onPlay: () => void;
  onFavorite: () => void;
  onLock: () => void;
  onClose: () => void;
}> = ({ channel, favorite, locked, canLock, onPlay, onFavorite, onLock, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const item = 'flex min-h-[52px] w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-label hover:bg-white/5';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Options for ${channel.name}`}
      className="fixed inset-0 z-40 flex items-end bg-black/70 lg:items-center lg:justify-center lg:p-4"
      onClick={onClose}
    >
      <div
        className="w-full rounded-t-2xl border-t border-white/10 bg-surface p-3 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:max-w-xs lg:rounded-xl lg:border lg:pb-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-3 py-2">
          <span className="truncate text-sm font-semibold text-label">{channel.name}</span>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-label-2 hover:bg-white/5">
            <X className="h-4 w-4" />
          </button>
        </div>
        <button type="button" className={item} onClick={onPlay}>
          <Play className="h-4 w-4 text-accent-text" /> Play
        </button>
        <button type="button" className={item} onClick={onFavorite}>
          <Heart className={`h-4 w-4 ${favorite ? 'fill-amber-400 text-amber-400' : 'text-label-2'}`} />
          {favorite ? 'Remove from favorites' : 'Add to favorites'}
        </button>
        {canLock && (
          <button type="button" className={item} onClick={onLock}>
            {locked ? <Unlock className="h-4 w-4 text-label-2" /> : <Lock className="h-4 w-4 text-label-2" />}
            {locked ? 'Unlock channel' : 'Lock channel'}
          </button>
        )}
      </div>
    </div>
  );
};
