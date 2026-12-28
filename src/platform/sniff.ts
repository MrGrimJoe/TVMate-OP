import type { MediaFormat } from '../types/media';

/** Names a link from the first bytes the server sends, however the address is written. Null means a web page or nothing. */
export function sniffFormat(head: Uint8Array): MediaFormat | null {
  if (!head.length) return null;
  const text = new TextDecoder().decode(head.subarray(0, 4096)).replace(/^\uFEFF/, '').trimStart();
  if (text.startsWith('#EXTM3U') || text.startsWith('#EXTINF')) {
    return /#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)/.test(text) ? 'hls' : 'm3u_playlist';
  }
  if (text.startsWith('[playlist]')) return 'pls_playlist';
  if (/<MPD[\s>]/.test(text)) return 'dash';
  if (/<tv[\s>]/.test(text) || text.includes('<!DOCTYPE tv')) return 'xmltv';
  if (/<playlist[\s>]/.test(text)) return 'xspf_playlist';
  if (/<asx[\s>]/i.test(text)) return 'asx_playlist';
  if (/^<(!doctype html|html)/i.test(text)) return null;
  // Camera feeds: a single JPEG, or an endless run of them (MJPEG).
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'snapshot';
  if (/^--[^\r\n]+\r?\n[\s\S]{0,200}?content-type:\s*image\/jpeg/i.test(text)) return 'mjpeg';
  const at = (offset: number, ascii: string) => [...ascii].every((c, i) => head[offset + i] === c.charCodeAt(0));
  if (at(4, 'ftyp')) return 'mp4';
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'webm';
  if (at(0, 'ID3')) return 'mp3';
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'wav';
  // MPEG-TS, and anything unnamed: the native player identifies far more than this list.
  return 'mpegts';
}
