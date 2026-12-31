import { describe, expect, it } from 'vitest';
import { PlaybackEngine, type PlaybackSnapshot } from '../src/player/PlaybackEngine';
import { decodeSubtitle, findActiveCueText, parseSubtitleContent } from '../src/player/subtitleParser';
import type { PlaybackTarget } from '../src/types/media';

const srt = '1\r\n00:00:01,000 --> 00:00:03,000\r\n<i>Hello</i>\r\n';
const title = (id: string) =>
  ({ id, kind: 'vod', sourceId: 's', title: id, streamUrl: 'https://p.example/a.mjpg', formatHint: 'mjpeg', isLive: false }) as PlaybackTarget;

describe('subtitles', () => {
  it('reads an SRT file', () => {
    const cues = parseSubtitleContent(srt);
    expect(findActiveCueText(cues, 2, 0)).toBe('Hello');
    expect(findActiveCueText(cues, 2, 1.5)).toBe('');
  });

  it('keeps a loaded file for the same title only', async () => {
    const engine = new PlaybackEngine();
    let snap!: PlaybackSnapshot;
    engine.subscribe((s) => (snap = s));
    await engine.load(title('one'));
    engine.loadExternalSubtitle('one.srt', srt);
    await engine.load(title('one'));
    expect(snap.subtitleTracks).toHaveLength(1);
    await engine.load(title('two'));
    expect(snap.subtitleTracks).toHaveLength(0);
    expect(snap.currentSubtitleTrackId).toBe('off');
  });
});

describe('subtitle files', () => {
  it('reads ASS, keeping commas and line breaks', () => {
    const ass = '[Events]\nDialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,{\\i1}Yes, sir\\NNow';
    expect(findActiveCueText(parseSubtitleContent(ass), 2, 0)).toBe('Yes, sir\nNow');
  });

  it('decodes Arabic and Western files that are not UTF-8', () => {
    expect(decodeSubtitle(new Uint8Array([0xe3, 0xd1, 0xcd, 0xc8, 0xc7]))).toBe('مرحبا');
    expect(decodeSubtitle(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe('café');
  });
});
