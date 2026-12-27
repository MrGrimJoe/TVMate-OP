import { describe, expect, it } from 'vitest';
import { parseM3uPlaylist } from '../src/adapters/m3uAdapter';
import { deriveCapabilities, planNavigation } from '../src/media/capabilities';
import { channelNumberLabel, matchesChannelQuery, orderChannels, summariseGroups } from '../src/media/channels';
import type { Channel } from '../src/types/media';

const ch = (over: Partial<Channel> & { id: string }): Channel => ({
  sourceId: 's1', number: 1, name: 'X', streamUrl: 'https://x/y.m3u8', group: 'G', ...over,
});

describe('channel order and numbers', () => {
  it('keeps the playlist order instead of sorting ids as text', () => {
    const list = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'].map((n, i) =>
      `#EXTINF:-1 group-title="G",${n}\nhttps://x.example/${i}.m3u8`).join('\n');
    const parsed = parseM3uPlaylist(`#EXTM3U\n${list}`, 's1');
    // simulate IndexedDB returning keys in text order (..._ch_1, ..._ch_10, ..._ch_2 ...)
    const textOrder = [...parsed.channels].sort((a, b) => a.id.localeCompare(b.id));
    expect(textOrder.map((c) => c.name).join('')).not.toBe('abcdefghijk');
    expect(orderChannels(textOrder, [{ id: 's1' }]).map((c) => c.name).join('')).toBe('abcdefghijk');
  });

  it('orders by source first, then by position', () => {
    const out = orderChannels(
      [ch({ id: '3', sourceId: 'b', order: 1 }), ch({ id: '2', sourceId: 'a', order: 2 }), ch({ id: '1', sourceId: 'a', order: 1 })],
      [{ id: 'a' }, { id: 'b' }]
    );
    expect(out.map((c) => c.id)).toEqual(['1', '2', '3']);
  });

  it('shows a channel number only when the source provided one', () => {
    const parsed = parseM3uPlaylist(
      '#EXTM3U\n#EXTINF:-1 tvg-chno="7" group-title="N",Seven\nhttps://x/7.m3u8\n#EXTINF:-1,Plain\nhttps://x/p.m3u8', 's1');
    expect(channelNumberLabel(parsed.channels[0])).toBe('7');
    expect(channelNumberLabel(parsed.channels[1])).toBeUndefined();
  });

  it('does not search on an invented number', () => {
    const plain = ch({ id: 'p', number: 42, name: 'Plain', numberFromSource: false });
    const numbered = ch({ id: 'n', number: 42, name: 'Numbered', numberFromSource: true });
    expect(matchesChannelQuery(plain, '42')).toBe(false);
    expect(matchesChannelQuery(numbered, '42')).toBe(true);
  });

  it('lists groups in playlist order with counts', () => {
    expect(summariseGroups([{ group: 'News' }, { group: 'Sports' }, { group: 'News' }])).toEqual([
      { name: 'News', count: 2 }, { name: 'Sports', count: 1 },
    ]);
  });
});

const empty = { channels: [], vod: [], series: [], cameras: [], epg: [], favorites: [], history: [] };

describe('capabilities and navigation', () => {
  it('a channel-only link needs no navigation, Home, or empty sections', () => {
    const cap = deriveCapabilities({ ...empty, channels: [{ group: 'A', logo: undefined, numberFromSource: false }] });
    const nav = planNavigation(cap);
    expect(cap.hasEpg).toBe(false);
    expect(cap.hasLogos).toBe(false);
    expect(nav.primary).toEqual(['live']);
    expect(nav.showNavigation).toBe(false);
    expect(nav.landing).toBe('live');
    expect(nav.secondary).toEqual(['sources', 'settings']);
  });

  it('shows only the sections that have content', () => {
    const cap = deriveCapabilities({
      ...empty,
      channels: [{ group: 'A' }], vod: [{ id: 'm' }],
    });
    const nav = planNavigation(cap);
    expect(nav.primary).toEqual(['home', 'live', 'vod']);
    expect(nav.primary).not.toContain('series');
    expect(nav.primary).not.toContain('cameras');
    expect(nav.showNavigation).toBe(true);
  });

  it('adds Favorites only after something is favourited', () => {
    const base = { ...empty, channels: [{ group: 'A' }] };
    expect(planNavigation(deriveCapabilities(base)).primary).not.toContain('favorites');
    const withFav = planNavigation(deriveCapabilities({ ...base, favorites: [{ id: 'f' }] }));
    expect(withFav.primary).toEqual(['home', 'live', 'favorites']);
  });

  it('adds Recordings to the main navigation only once there are recordings', () => {
    const cap = deriveCapabilities({ ...empty, channels: [{ group: 'A' }] });
    expect(planNavigation(cap).primary).not.toContain('recordings');
    const withRec = planNavigation(cap, { recordings: 2 });
    expect(withRec.primary).toEqual(['live', 'recordings']);
    expect(withRec.secondary).not.toContain('recordings');
  });

  it('with no content at all, lands on the welcome screen with no empty pages', () => {
    const nav = planNavigation(deriveCapabilities({ ...empty, history: [{ id: 'h' }] }));
    expect(nav.landing).toBe('home');
    expect(nav.primary).toEqual([]);
  });

  it('offers Recordings to camera users only', () => {
    const cap = deriveCapabilities({ ...empty, cameras: [{ id: 'c' }] });
    expect(planNavigation(cap).secondary).toContain('recordings');
  });
});

import { moveWidget, resolveHomeWidgets } from '../src/media/homeLayout';

describe('home widgets', () => {
  it('lists only widgets that have data, in the default order', () => {
    expect(resolveHomeWidgets(['movies', 'continue']).map((w) => w.id)).toEqual(['continue', 'movies']);
    expect(resolveHomeWidgets([])).toEqual([]);
  });

  it('respects a saved order and hides what the person hid', () => {
    const out = resolveHomeWidgets(['continue', 'movies', 'series'], { order: ['series', 'continue', 'movies'], hidden: ['movies'] });
    expect(out).toEqual([
      { id: 'series', hidden: false },
      { id: 'continue', hidden: false },
      { id: 'movies', hidden: true },
    ]);
  });

  it('ignores saved widgets that no longer have data and places new ones by default', () => {
    const out = resolveHomeWidgets(['movies', 'cameras'], { order: ['series', 'movies'], hidden: [] });
    expect(out.map((w) => w.id)).toEqual(['movies', 'cameras']);
  });

  it('moves a widget one step and stops at the ends', () => {
    expect(moveWidget(['continue', 'movies', 'series'], 'movies', -1)).toEqual(['movies', 'continue', 'series']);
    expect(moveWidget(['continue', 'movies'], 'continue', -1)).toEqual(['continue', 'movies']);
    expect(moveWidget(['continue', 'movies'], 'movies', 1)).toEqual(['continue', 'movies']);
  });
});
