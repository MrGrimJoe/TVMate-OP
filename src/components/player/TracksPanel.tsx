import { Check } from 'lucide-react';
import React, { useState } from 'react';
import type { OnlineSubtitle } from '../../media/onlineSubtitles';
import type { PlaybackEngine, PlaybackSnapshot } from '../../player/PlaybackEngine';

export const SUB_SIZES = { small: 'text-sm sm:text-base', normal: 'text-base sm:text-lg', large: 'text-xl sm:text-3xl' };
export type SubSize = keyof typeof SUB_SIZES;

interface Props {
  snap: PlaybackSnapshot | null;
  engine: PlaybackEngine | null;
  canSearch: boolean;
  online: OnlineSubtitle[];
  message: string;
  onSearch: () => void;
  onPick: (sub: OnlineSubtitle) => void;
  onLoadFile: () => void;
  subSize: SubSize;
  onSize: (size: SubSize) => void;
}

const Option: React.FC<{ selected?: boolean; onClick: () => void; children: React.ReactNode }> = ({ selected, onClick, children }) => (
  <button
    type="button"
    data-nav-focusable="true"
    aria-pressed={selected}
    onClick={onClick}
    className={`flex min-h-[40px] w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-white/10 ${selected ? 'font-semibold text-label' : 'text-label-2'}`}
  >
    <Check className={`h-4 w-4 shrink-0 ${selected ? '' : 'invisible'}`} />
    <span className="truncate">{children}</span>
  </button>
);

const small = 'rounded-md bg-elevated px-2.5 py-1.5 text-xs text-label hover:bg-hover';

/** Two plain lists, audio and subtitles. Everything else waits behind "Options". */
export const TracksPanel: React.FC<Props> = ({ snap, engine, canSearch, online, message, onSearch, onPick, onLoadFile, subSize, onSize }) => {
  const [more, setMore] = useState(false);
  const current = snap?.currentSubtitleTrackId ?? 'off';
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <section aria-label="Audio">
          <p className="mb-1 px-2 text-sm font-bold text-label">Audio</p>
          {snap?.audioTracks.length ? (
            snap.audioTracks.map((t) => (
              <Option key={t.id} selected={snap.currentAudioTrackId === t.id} onClick={() => engine?.setAudioTrack(t.id)}>{t.label}</Option>
            ))
          ) : (
            <Option selected onClick={() => {}}>Original</Option>
          )}
        </section>
        <section aria-label="Subtitles">
          <p className="mb-1 px-2 text-sm font-bold text-label">Subtitles</p>
          <Option selected={current === 'off'} onClick={() => engine?.setSubtitleTrack('off')}>Off</Option>
          {snap?.subtitleTracks.map((t) => (
            <Option key={t.id} selected={current === t.id} onClick={() => engine?.setSubtitleTrack(t.id)}>{t.label}</Option>
          ))}
          {online.map((sub) => (
            <Option key={sub.id} onClick={() => onPick(sub)}>{sub.label} (online)</Option>
          ))}
          {canSearch && !online.length && (
            <button type="button" data-nav-focusable="true" onClick={onSearch} className="min-h-[40px] px-2 text-left text-sm text-accent-text">Search online</button>
          )}
        </section>
      </div>
      {message && <p role="status" className="mt-2 px-2 text-xs text-label-2">{message}</p>}

      <div className="mt-2 border-t border-white/10 pt-2">
        <button type="button" data-nav-focusable="true" aria-expanded={more} onClick={() => setMore(!more)} className="px-2 py-1 text-xs text-label-2 hover:text-label">
          {more ? 'Hide options' : 'Subtitle options'}
        </button>
        {more && (
          <div className="space-y-2 px-2 pt-1">
            <div className="flex items-center gap-1.5">
              <span className="mr-auto text-xs text-label-2">Size</span>
              {(Object.keys(SUB_SIZES) as SubSize[]).map((size) => (
                <button key={size} type="button" aria-pressed={subSize === size} onClick={() => onSize(size)}
                  className={`capitalize ${subSize === size ? 'rounded-md bg-label px-2.5 py-1.5 text-xs text-canvas' : small}`}>{size}</button>
              ))}
            </div>
            {current !== 'off' && (
              <div className="flex items-center gap-1.5">
                <span className="mr-auto text-xs text-label-2">Timing {snap && snap.subtitleOffsetSeconds > 0 ? '+' : ''}{snap?.subtitleOffsetSeconds ?? 0}s</span>
                <button type="button" onClick={() => engine?.adjustSubtitleSync(-0.5)} className={small}>Earlier</button>
                <button type="button" onClick={() => engine?.adjustSubtitleSync(0.5)} className={small}>Later</button>
              </div>
            )}
            <button type="button" data-nav-focusable="true" onClick={onLoadFile} className={small}>Load a subtitle file</button>
          </div>
        )}
      </div>
    </div>
  );
};
