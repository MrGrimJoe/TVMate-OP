import { describe, expect, it } from 'vitest';
import { looksLikeTv, nextBox } from './tv';

const b = (x: number, y: number) => ({ x, y, w: 100, h: 50 });

describe('tv navigation', () => {
  it('prefers the neighbour in the same row or column', () => {
    expect(nextBox(b(0, 0), [b(120, 200), b(240, 0)], 'ArrowRight')).toBe(1);
    expect(nextBox(b(0, 0), [b(300, 60), b(0, 120)], 'ArrowDown')).toBe(1);
    expect(nextBox(b(0, 0), [b(120, 0)], 'ArrowLeft')).toBe(-1);
  });
  it('detects TVs and honours ?tv=', () => {
    expect(looksLikeTv('Mozilla/5.0 (SMART-TV; Tizen 6.0)', '')).toBe(true);
    expect(looksLikeTv('Mozilla/5.0 (Windows NT 10.0)', '?tv=1')).toBe(true);
    expect(looksLikeTv('Mozilla/5.0 (Linux; Android TV)', '?tv=0')).toBe(false);
  });
});
