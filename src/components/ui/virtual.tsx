import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Windowed rendering: only the rows (or grid rows) near the viewport exist in the page, so a catalogue of
 * tens of thousands of items costs the same as one of a few dozen.
 */

export interface WindowInput {
  scrollTop: number;
  viewport: number;
  rowHeight: number;
  count: number;
  overscan?: number;
}
export interface WindowResult {
  start: number;
  /** Exclusive. */
  end: number;
  padTop: number;
  padBottom: number;
  total: number;
}

export function computeWindow({ scrollTop, viewport, rowHeight, count, overscan = 6 }: WindowInput): WindowResult {
  const total = count * rowHeight;
  if (count <= 0 || rowHeight <= 0) return { start: 0, end: 0, padTop: 0, padBottom: 0, total: 0 };
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight);
  const last = Math.ceil((Math.max(0, scrollTop) + Math.max(0, viewport)) / rowHeight);
  const start = Math.min(count, Math.max(0, first - overscan));
  const end = Math.min(count, Math.max(start, last + overscan));
  return { start, end, padTop: start * rowHeight, padBottom: (count - end) * rowHeight, total };
}

/** Columns for the poster grids, matching the Tailwind breakpoints the grids used before. */
export function columnsForWidth(viewportWidth: number): number {
  if (viewportWidth >= 1280) return 6;
  if (viewportWidth >= 1024) return 5;
  if (viewportWidth >= 768) return 4;
  if (viewportWidth >= 640) return 3;
  return 2;
}

// ------------------------------------------------------------------ list

interface ListProps<T> {
  items: readonly T[];
  rowHeight: number;
  getKey: (item: T) => string;
  renderRow: (item: T, index: number) => React.ReactNode;
  className?: string;
  label: string;
  empty?: React.ReactNode;
  overscan?: number;
}

/** A vertically scrolling list with rows of one fixed height. It is its own scroll container. */
export function VirtualList<T>({ items, rowHeight, getKey, renderRow, className = '', label, empty, overscan = 8 }: ListProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(600);
  const raf = useRef(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setViewport(el.clientHeight);
    const ro = new ResizeObserver(() => setViewport(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onScroll = useCallback(() => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      if (ref.current) setScrollTop(ref.current.scrollTop);
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const w = computeWindow({ scrollTop, viewport, rowHeight, count: items.length, overscan });

  return (
    <div ref={ref} onScroll={onScroll} className={`overflow-y-auto ${className}`} role="list" aria-label={label} aria-rowcount={items.length}>
      {items.length === 0 ? (
        empty
      ) : (
        <div style={{ paddingTop: w.padTop, paddingBottom: w.padBottom }}>
          {items.slice(w.start, w.end).map((item, i) => (
            <div key={getKey(item)} role="listitem" aria-posinset={w.start + i + 1} aria-setsize={items.length} style={{ height: rowHeight }}>
              {renderRow(item, w.start + i)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ grid

function scrollParentOf(el: HTMLElement | null): HTMLElement | Window {
  let node = el?.parentElement ?? null;
  while (node && node !== document.body) {
    const oy = getComputedStyle(node).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight + 1) return node;
    node = node.parentElement;
  }
  return window;
}

interface GridProps<T> {
  items: readonly T[];
  getKey: (item: T) => string;
  renderItem: (item: T) => React.ReactNode;
  /** Height of one card below the poster (title and meta lines), in px. */
  captionHeight: number;
  /** Width / height of the poster, e.g. 2/3. */
  posterRatio: number;
  gap?: number;
  label: string;
  overscanRows?: number;
}

/** A responsive poster grid that windows against whatever scrolls it (the page or a scrolling parent). */
export function VirtualGrid<T>({ items, getKey, renderItem, captionHeight, posterRatio, gap = 16, label, overscanRows = 2 }: GridProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  const [cols, setCols] = useState(() => columnsForWidth(typeof window === 'undefined' ? 1280 : window.innerWidth));
  const [range, setRange] = useState({ scrollTop: 0, viewport: 800 });
  const raf = useRef(0);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const parent = scrollParentOf(el);
    const top = el.getBoundingClientRect().top;
    if (parent === window) {
      // How far the top of the grid has scrolled above the top of the window.
      setRange({ scrollTop: Math.max(0, -top), viewport: window.innerHeight });
    } else {
      const p = parent as HTMLElement;
      setRange({ scrollTop: Math.max(0, p.getBoundingClientRect().top - top), viewport: p.clientHeight });
    }
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      setWidth(el.clientWidth);
      setCols(columnsForWidth(window.innerWidth));
      measure();
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    const parent = scrollParentOf(el);
    const onScroll = () => {
      if (raf.current) return;
      raf.current = requestAnimationFrame(() => {
        raf.current = 0;
        measure();
      });
    };
    parent.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      parent.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', update);
      cancelAnimationFrame(raf.current);
    };
  }, [measure]);

  const cardWidth = Math.max(40, (width - gap * (cols - 1)) / cols);
  const rowHeight = Math.round(cardWidth / posterRatio + captionHeight + gap);
  const rowCount = Math.ceil(items.length / cols);
  const w = computeWindow({ scrollTop: range.scrollTop, viewport: range.viewport, rowHeight, count: rowCount, overscan: overscanRows });
  const slice = items.slice(w.start * cols, w.end * cols);

  return (
    <div ref={ref} role="list" aria-label={label} aria-rowcount={rowCount}>
      <div style={{ paddingTop: w.padTop, paddingBottom: w.padBottom }}>
        <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, columnGap: gap, rowGap: gap }}>
          {slice.map((item) => (
            <div key={getKey(item)} role="listitem">{renderItem(item)}</div>
          ))}
        </div>
      </div>
    </div>
  );
}
