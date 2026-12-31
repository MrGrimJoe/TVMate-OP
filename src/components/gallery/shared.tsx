import { Check, Play, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Button, inputClass } from '../ui/primitives';
import { clock, type Entry } from './entries';

/** While a press-and-drag is under way, the page must not scroll with the finger. */
export function useScrollLock(active: React.RefObject<unknown>) {
  useEffect(() => {
    const block = (e: TouchEvent) => { if (active.current) e.preventDefault(); };
    window.addEventListener('touchmove', block, { passive: false });
    return () => window.removeEventListener('touchmove', block);
  }, [active]);
}

export const Thumb: React.FC<{ entry: Entry }> = ({ entry }) => (
  <>
    {entry.poster ? <img src={entry.poster} alt="" draggable={false} loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center break-all p-2 text-xs text-label-2">{entry.name}</span>}
    {entry.kind === 'video' && <span className="absolute right-1.5 top-1 flex items-center gap-1 text-xs font-medium tabular-nums text-white [text-shadow:0_0_4px_#000]">{clock(entry.seconds)}<Play className="h-3 w-3 fill-current" /></span>}
  </>
);

/** Full screen "tap to choose". Used for a new album, adding to an album and adding clips in the editor. */
export const Picker: React.FC<{ title: string; entries: Entry[]; askName?: boolean; onCancel: () => void; onDone: (ids: string[], name: string) => void }> = ({ title, entries, askName, onCancel, onDone }) => {
  const [ids, setIds] = useState<string[]>([]);
  const [name, setName] = useState('');
  return (
    <div role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => e.key === 'Escape' && onCancel()} className="sheet-in fixed inset-0 z-50 flex flex-col bg-canvas pt-[env(safe-area-inset-top)] text-label">
      <div className="flex items-center gap-2 p-2">
        <button type="button" aria-label="Cancel" onClick={onCancel} className="flex h-11 w-11 items-center justify-center rounded-full active:scale-90"><X className="h-5 w-5" /></button>
        <h2 className="flex-1 text-lg font-semibold">{title}</h2>
        <Button variant="primary" disabled={askName ? !name.trim() : !ids.length} onClick={() => onDone(ids, name.trim())}>{askName ? 'Create' : ids.length ? `Add ${ids.length}` : 'Add'}</Button>
      </div>
      {askName && <input autoFocus aria-label="Album name" placeholder="Album name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} mx-3 mb-2`} />}
      <ul className="gallery-grid content-start overflow-y-auto overscroll-contain pb-8" style={{ '--tile': '7rem', '--tile-wide': '10rem' } as React.CSSProperties}>
        {entries.map((e) => {
          const on = ids.includes(e.id);
          return (
            <li key={e.id} className="bg-surface">
              <button type="button" aria-label={e.name} aria-pressed={on} onClick={() => setIds((p) => (on ? p.filter((x) => x !== e.id) : [...p, e.id]))} className="relative block aspect-square w-full overflow-hidden active:scale-95">
                <Thumb entry={e} />
                <span className={`absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white ${on ? 'bg-accent text-white' : 'bg-black/30'}`}>{on && <Check className="h-4 w-4" />}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {!entries.length && <p className="p-6 text-center text-sm text-label-2">Nothing left to add.</p>}
    </div>
  );
};
