import { describe, expect, it } from 'vitest';
import { findActiveCueText, parseSubtitleContent, toSrt } from './subtitleParser';

const srt = '1\n00:00:01,000 --> 00:00:02,000\nHello\nthere\n\n2\n00:00:03,000 --> 00:00:04,000\nBye\n';
const want = [{ start: 1, end: 2, text: 'Hello\nthere' }, { start: 3, end: 4, text: 'Bye' }];

describe('subtitle parsing', () => {
  it('reads a normal file', () => expect(parseSubtitleContent(srt)).toEqual(want));
  it('does not pile the file into one caption when blank lines hold spaces', () => {
    expect(parseSubtitleContent(srt.replace(/\n\n/g, '\n \n'))).toEqual(want);
  });
  it('copes with no blank lines and doubled carriage returns', () => {
    expect(parseSubtitleContent(srt.replace(/\n\n/g, '\n'))).toEqual(want);
    expect(parseSubtitleContent(srt.replace(/\n/g, '\r\r\n'))).toEqual(want);
  });
  it('shows nothing between cues', () => {
    const cues = parseSubtitleContent(srt);
    expect(findActiveCueText(cues, 2.5, 0)).toBe('');
    expect(findActiveCueText(cues, 3.5, 0)).toBe('Bye');
  });
  it('reads WebVTT with notes and cue names', () => {
    expect(parseSubtitleContent('WEBVTT\n\nNOTE made by\nsomeone\n\nintro\n00:01.000 --> 00:02.000 line:0\nHi')).toEqual([{ start: 1, end: 2, text: 'Hi' }]);
  });
  it('survives a round trip to SRT', () => expect(parseSubtitleContent(toSrt(want))).toEqual(want));
});
