import React, { useEffect, useRef, useState } from 'react';
import { MediaArtwork } from './MediaArtwork';

/** Calls back while the marker is near the screen, so long lists grow as they are scrolled. */
export function More({ onSee }: { onSee: () => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !ref.current) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && onSee(), { rootMargin: '400px' });
    io.observe(ref.current);
    return () => io.disconnect();
  });
  return <span ref={ref} aria-hidden="true" className="block h-px w-px shrink-0" />;
}

export interface Card {
  id: string;
  title: string;
  poster?: string;
}

function Row<T extends Card>({ title, items, onOpen, onAll }: { title: string; items: T[]; onOpen: (item: T) => void; onAll: () => void }) {
  const [shown, setShown] = useState(16);
  return (
    <section aria-label={title} className="row-lazy space-y-2">
      <div className="flex items-center justify-between gap-3 px-4 lg:px-6">
        <h2 className="truncate text-base font-semibold text-label">{title}</h2>
        {items.length > 8 && (
          <button type="button" data-nav-focusable="true" onClick={onAll} className="shrink-0 text-xs text-label-2 hover:text-label">
            See all {items.length}
          </button>
        )}
      </div>
      <div className="rail no-scrollbar flex gap-3 overflow-x-auto px-4 lg:px-6">
        {items.slice(0, shown).map((item) => (
          <button key={item.id} type="button" data-nav-focusable="true" onClick={() => onOpen(item)} className="group w-28 shrink-0 text-left sm:w-36">
            <div className="aspect-[2/3] overflow-hidden rounded-md bg-surface">
              <MediaArtwork src={item.poster} alt={item.title} kind="poster" className="h-full w-full object-cover" />
            </div>
            <p className="mt-1.5 truncate text-xs text-label-2">{item.title}</p>
          </button>
        ))}
        {shown < items.length && <More onSee={() => setShown((n) => n + 16)} />}
      </div>
    </section>
  );
}

export function PosterRows<T extends Card>({ rows, onOpen }: { rows: [string, T[]][]; onOpen: (item: T) => void }) {
  const [shown, setShown] = useState(8);
  const [open, setOpen] = useState<string | null>(null);
  const all = rows.find(([title]) => title === open);
  if (all) {
    return (
      <div className="space-y-3">
        <button type="button" data-nav-focusable="true" autoFocus onClick={() => setOpen(null)} className="min-h-[44px] px-4 text-sm font-medium text-accent-text lg:px-6">
          ‹ {all[0]}
        </button>
        <PosterGrid items={all[1]} onOpen={onOpen} />
      </div>
    );
  }
  return (
    <div className="space-y-7">
      {rows.slice(0, shown).map(([title, items]) => <Row key={title} title={title} items={items} onOpen={onOpen} onAll={() => setOpen(title)} />)}
      {shown < rows.length && <More onSee={() => setShown((n) => n + 8)} />}
    </div>
  );
}

export function PosterGrid<T extends Card>({ items, onOpen }: { items: T[]; onOpen: (item: T) => void }) {
  const [shown, setShown] = useState(30);
  return (
    <div className="grid grid-cols-3 gap-3 px-4 sm:grid-cols-4 lg:grid-cols-7 lg:px-6">
      {items.slice(0, shown).map((item) => (
        <button key={item.id} type="button" data-nav-focusable="true" onClick={() => onOpen(item)} className="group min-w-0 text-left">
          <div className="aspect-[2/3] overflow-hidden rounded-md bg-surface">
            <MediaArtwork src={item.poster} alt={item.title} kind="poster" className="h-full w-full object-cover" />
          </div>
          <p className="mt-1.5 truncate text-xs text-label-2">{item.title}</p>
        </button>
      ))}
      {shown < items.length && <More onSee={() => setShown((n) => n + 30)} />}
    </div>
  );
}
