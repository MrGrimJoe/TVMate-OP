import { nativeExit, setBackHandler } from './host';

const TV_AGENT = /\b(SmartTV|SMART-TV|Tizen|Web0S|webOS|AFT[A-Z]+|BRAVIA|GoogleTV|Android TV|HbbTV|CrKey)\b/i;

export const looksLikeTv = (userAgent: string, search: string): boolean => {
  const forced = new URLSearchParams(search).get('tv');
  return forced === null ? TV_AGENT.test(userAgent) : forced !== '0';
};

export interface Box { x: number; y: number; w: number; h: number }
export type Direction = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

/** Index of the closest box in the pressed direction, or -1. Sideways offset costs more than distance. */
export function nextBox(from: Box, boxes: Box[], dir: Direction): number {
  const horizontal = dir === 'ArrowLeft' || dir === 'ArrowRight';
  const sign = dir === 'ArrowRight' || dir === 'ArrowDown' ? 1 : -1;
  let best = -1;
  let bestScore = Infinity;
  boxes.forEach((b, i) => {
    const dx = b.x + b.w / 2 - (from.x + from.w / 2);
    const dy = b.y + b.h / 2 - (from.y + from.h / 2);
    const along = (horizontal ? dx : dy) * sign;
    if (along <= 1) return;
    const gap = horizontal
      ? Math.max(0, b.y - (from.y + from.h), from.y - (b.y + b.h))
      : Math.max(0, b.x - (from.x + from.w), from.x - (b.x + b.w));
    const score = along + gap * 4 + Math.abs(horizontal ? dy : dx) * 0.3;
    if (score < bestScore) {
      best = i;
      bestScore = score;
    }
  });
  return best;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])';

const topLayer = (): HTMLElement =>
  Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"],[data-tv-player]')).pop() ?? document.body;

function onKey(e: KeyboardEvent): void {
  if (document.documentElement.dataset.tvPlaying) return;
  if (e.keyCode === 10009 || e.keyCode === 461) {
    e.preventDefault();
    return back();
  }
  if (!e.key.startsWith('Arrow')) return;
  const dir = e.key as Direction;
  const layer = topLayer();
  const active = document.activeElement as HTMLElement | null;
  const inLayer = Boolean(active && active !== document.body && active !== layer && layer.contains(active));

  // In the player with no control selected, left/right keep their seek meaning.
  // With no control selected: live TV keeps Up/Down for channels, video keeps Left/Right for seeking.
  if (layer.hasAttribute('data-tv-player') && !inLayer) {
    const vertical = dir === 'ArrowUp' || dir === 'ArrowDown';
    if (layer.hasAttribute('data-live') ? vertical : !vertical) return;
  }
  // Sliders and text fields keep left/right until the caret reaches an edge.
  if (active instanceof HTMLInputElement && (dir === 'ArrowLeft' || dir === 'ArrowRight')) {
    if (active.type === 'range') return;
    const at = active.selectionStart;
    if (at !== null && (dir === 'ArrowLeft' ? at > 0 : at < active.value.length)) return;
  }

  const items = Array.from(layer.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => {
    const r = el.getBoundingClientRect();
    return el !== active && r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  });
  const box = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  };
  const target = inLayer ? items[nextBox(box(active!), items.map(box), dir)] : items[0];
  if (!target) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

let lastBack = 0;

/** Remote "Back": close the top layer, else go home; twice on home leaves the app. */
function back(): void {
  if (topLayer() !== document.body) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return;
  }
  const now = Date.now();
  if (now - lastBack < 2000) return nativeExit();
  lastBack = now;
  document.querySelector<HTMLElement>('[aria-label="TVMate home"]')?.click();
}

export function initTv(enabled: boolean): void {
  setBackHandler(back);
  if (!enabled) return;
  document.documentElement.dataset.tv = 'true';
  // TVs report a small CSS width; lay out as a desktop screen instead of a phone.
  document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=1280');
  window.addEventListener('keydown', onKey, true);
}
