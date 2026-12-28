import { describe, expect, it } from 'vitest';
import { sniffFormat } from './sniff';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('content sniffing', () => {
  it('names what the server sends', () => {
    expect(sniffFormat(bytes('#EXTM3U\n#EXTINF:-1,One\nhttp://a/b'))).toBe('m3u_playlist');
    expect(sniffFormat(bytes('#EXTM3U\n#EXT-X-TARGETDURATION:6'))).toBe('hls');
    expect(sniffFormat(bytes('<?xml version="1.0"?><MPD type="static">'))).toBe('dash');
    expect(sniffFormat(bytes('<?xml version="1.0"?><tv generator-info-name="x">'))).toBe('xmltv');
    expect(sniffFormat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('snapshot');
    expect(sniffFormat(bytes('--frame\r\nContent-Type: image/jpeg\r\n'))).toBe('mjpeg');
    expect(sniffFormat(new Uint8Array([0x47, 0x40, 0, 0x10]))).toBe('mpegts');
    expect(sniffFormat(bytes('<!DOCTYPE html><title>x</title>'))).toBeNull();
    expect(sniffFormat(bytes(''))).toBeNull();
  });
});
