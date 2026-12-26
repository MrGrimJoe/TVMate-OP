import { describe, expect, it } from 'vitest';
import { m3uCatchupUrl } from './templates';

const run = (mode: string, template?: string, url = 'http://h/ch/index.m3u8') => m3uCatchupUrl(url, mode, template, 1_000_000, 4_600_000, 9_000_000);

describe('m3u catch-up', () => {
  it('builds each common form', () => {
    expect(run('shift')).toBe('http://h/ch/index.m3u8?utc=1000&lutc=9000');
    expect(run('append', '?s={utc}&d={duration:60}')).toBe('http://h/ch/index.m3u8?s=1000&d=60');
    expect(run('default', 'http://h/a/${start}-${end}')).toBe('http://h/a/1000-4600');
    expect(run('flussonic')).toBe('http://h/ch/index-1000-3600.m3u8');
    expect(run('shift', undefined, 'http://h/a|User-Agent=x')).toBe('http://h/a?utc=1000&lutc=9000|User-Agent=x');
  });
  it('refuses what it cannot build', () => {
    expect(run('default')).toBeNull();
    expect(run('unknown')).toBeNull();
  });
});
