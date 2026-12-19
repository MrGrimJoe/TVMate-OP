import { describe, expect, it } from 'vitest';
import { parseM3uPlaylist } from '../src/adapters/m3uAdapter';

describe('parseM3uPlaylist', () => {
  it('keeps commas inside titles and quoted attributes', () => {
    const text = [
      '#EXTM3U',
      '#EXTINF:-1 tvg-id="a" group-title="News, Sports",Channel One, HD',
      'https://example.com/live/a.m3u8',
    ].join('\n');
    const res = parseM3uPlaylist(text, 'src1');
    expect(res.channels).toHaveLength(1);
    expect(res.channels[0].name).toBe('Channel One, HD');
    expect(res.channels[0].group).toBe('News, Sports');
  });

  it('attaches DRM from #KODIPROP lines and flags it', () => {
    const text = [
      '#EXTM3U',
      '#EXTINF:-1 group-title="Premium",Protected',
      '#KODIPROP:inputstream.adaptive.license_type=com.widevine.alpha',
      '#KODIPROP:inputstream.adaptive.license_key=https://lic.example.com/w||R{SSM}|',
      'https://example.com/live/p.mpd',
    ].join('\n');
    const res = parseM3uPlaylist(text, 'src1');
    expect(res.channels[0].drm?.[0].system).toBe('widevine');
    expect(res.channels[0].formatHint).toBe('dash');
    expect(res.warnings.join(' ')).toMatch(/protected stream/);
  });

  it('does not leak DRM settings onto the next entry', () => {
    const text = [
      '#EXTM3U',
      '#EXTINF:-1,Protected',
      '#KODIPROP:inputstream.adaptive.license_type=com.widevine.alpha',
      '#KODIPROP:inputstream.adaptive.license_key=https://lic.example.com/w',
      'https://example.com/a.mpd',
      '#EXTINF:-1,Clear',
      'https://example.com/b.m3u8',
    ].join('\n');
    const res = parseM3uPlaylist(text, 'src1');
    expect(res.channels[0].drm).toBeDefined();
    expect(res.channels[1].drm).toBeUndefined();
  });

  it('rejects an HLS media manifest passed as a playlist', () => {
    expect(() =>
      parseM3uPlaylist('#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nseg.ts', 's')
    ).toThrow(/HLS/);
  });
});
