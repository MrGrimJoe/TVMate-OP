import { describe, expect, it } from 'vitest';
import { archiveDays, canCatchUp, catchupUrlFor, pastPrograms, timeshiftStamp, xtreamTimeshiftUrl } from '../src/catchup/catchup';
import type { EpgProgram } from '../src/types/media';

const live = 'https://p.example:8443/live/{{xt_user}}/{{xt_pass}}/1234.m3u8';
const HOUR = 3_600_000;

describe('Xtream timeshift addresses', () => {
  it('rewrites /live/ to /timeshift/ with minutes and a local-time stamp, keeping credential placeholders', () => {
    const start = new Date(2026, 11, 20, 21, 5).getTime();
    expect(timeshiftStamp(start)).toBe('2026-12-20:21-05');
    expect(xtreamTimeshiftUrl(live, start, 59.2)).toBe('https://p.example:8443/timeshift/{{xt_user}}/{{xt_pass}}/60/2026-12-20:21-05/1234.m3u8');
  });
  it('keeps extension and query, and refuses anything that is not a live address', () => {
    expect(xtreamTimeshiftUrl('http://h/live/u/p/9.ts?x=1', Date.now(), 30)).toMatch(/\/timeshift\/u\/p\/30\/.+\/9\.ts\?x=1$/);
    expect(xtreamTimeshiftUrl('https://h/movie/u/p/9.mp4', Date.now(), 30)).toBeNull();
    expect(xtreamTimeshiftUrl(live, Date.now(), 0)).toBeNull();
  });
  it('reads archive length as days, or hours when the number is too big to be days', () => {
    expect([archiveDays(3), archiveDays(7), archiveDays(72), archiveDays(168), archiveDays(0), archiveDays(undefined)]).toEqual([3, 7, 3, 7, undefined, undefined]);
  });
});

describe('catch-up eligibility', () => {
  const now = Date.UTC(2026, 11, 21, 12, 0);
  const prog = (id: string, startH: number, endH: number): EpgProgram => ({ id, sourceId: 's', channelEpgId: 'c', title: id, start: now - startH * HOUR, end: now - endH * HOUR });
  const ch = { supportsCatchup: true, streamUrl: live, catchupDays: 2 };

  it('needs provider support and an Xtream-style address', () => {
    expect(canCatchUp(ch)).toBe(true);
    expect(canCatchUp({ ...ch, supportsCatchup: false })).toBe(false);
    expect(canCatchUp({ ...ch, streamUrl: 'https://cdn.example/a.m3u8' })).toBe(false);
  });

  it('lists finished programmes inside the window, newest first, and no others', () => {
    const list = [prog('old', 80, 79), prog('a', 30, 29), prog('b', 5, 4), prog('now', 1, -1), prog('future', -2, -3)];
    expect(pastPrograms(list, ch, now).map((p) => p.id)).toEqual(['b', 'a']);
    expect(pastPrograms(list, ch, now, 1).map((p) => p.id)).toEqual(['b']);
  });

  it('only builds a replay address for a finished programme within the archive', () => {
    expect(catchupUrlFor(ch, prog('b', 5, 4), now)).toContain('/timeshift/');
    expect(catchupUrlFor(ch, prog('now', 1, -1), now)).toBeNull();
    expect(catchupUrlFor(ch, prog('old', 80, 79), now)).toBeNull();
    expect(catchupUrlFor({ ...ch, supportsCatchup: false }, prog('b', 5, 4), now)).toBeNull();
  });
});
