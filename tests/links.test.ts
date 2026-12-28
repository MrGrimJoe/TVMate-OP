import { describe, expect, it } from 'vitest';
import { detectLink, normaliseTypedAddress } from '../src/links/detect';
import { entriesToM3u, parseAsx, parsePlaylist, parsePls, parseXspf } from '../src/links/playlists';
import { rewriteKnownHost } from '../src/links/rewrites';

const ctx = { pageHost: 'tvmate.example', pageProtocol: 'https:' };
const d = (s: string) => detectLink(s, ctx);

describe('typed addresses', () => {
  it('adds http:// to what camera apps show', () => {
    expect(normaliseTypedAddress('192.168.1.20:8080/video')).toEqual({ text: 'http://192.168.1.20:8080/video', assumedHttp: true });
    expect(normaliseTypedAddress('cam.example.com/stream.m3u8').assumedHttp).toBe(true);
    expect(normaliseTypedAddress('rtsp://cam/stream1').assumedHttp).toBe(false);
    expect(normaliseTypedAddress('https://a.example').assumedHttp).toBe(false);
    expect(normaliseTypedAddress('just words').assumedHttp).toBe(false);
  });
});

describe('streams and files', () => {
  it.each([
    ['https://cdn.example/live/index.m3u8', 'hls', 'play'],
    ['https://cdn.example/manifest.mpd', 'dash', 'play'],
    ['https://cdn.example/movie.mp4', 'mp4', 'play'],
    ['https://cdn.example/movie.mkv', 'mkv', 'play'],
    ['https://cdn.example/live/12.ts', 'mpegts', 'play'],
    ['https://cdn.example/live.flv', 'flv', 'play'],
    ['https://radio.example/stream.mp3', 'mp3', 'play'],
    ['https://radio.example/stream.opus', 'opus', 'play'],
    ['https://radio.example/album.flac', 'flac', 'play'],
  ])('%s is %s and plays directly', (url, format, action) => {
    const r = d(url);
    expect(r.valid).toBe(true);
    expect(r.format).toBe(format);
    expect(r.action).toBe(action);
    expect(r.engine).not.toBe('');
  });

  it('marks audio as audio and live formats as live', () => {
    expect(d('https://radio.example/stream.mp3').family).toBe('audio');
    expect(d('https://cdn.example/live/12.ts').isLive).toBe(true);
    expect(d('https://cdn.example/movie.mp4').isLive).toBe(false);
  });

  it('refuses addresses it cannot use', () => {
    expect(d('javascript:alert(1)').valid).toBe(false);
    expect(d('file:///etc/passwd').valid).toBe(false);
    expect(d('not a link').valid).toBe(false);
    expect(d('').valid).toBe(false);
  });
});

describe('gateway protocols', () => {
  it.each(['rtsp://u:p@10.0.0.5/stream1', 'rtmp://live.example/app/key', 'srt://host:9000?streamid=x', 'udp://239.0.0.1:1234'])(
    '%s needs a gateway and says so as a blocker',
    (url) => {
      const r = d(url);
      expect(r.valid).toBe(true);
      expect(r.action).toBe('needs_gateway');
      expect(r.requirements.some((x) => x.level === 'blocker' && /gateway/i.test(x.text))).toBe(true);
    }
  );
});

describe('cameras', () => {
  it.each([
    ['http://192.168.1.20:8080/video', 'ip-webcam', 'mjpeg', 'add_camera'],
    ['192.168.1.20:8080/video', 'ip-webcam', 'mjpeg', 'add_camera'],
    ['http://192.168.1.20:8080/shot.jpg', 'ip-webcam-snapshot', 'snapshot', 'add_camera'],
    ['http://192.168.1.21:4747/video', 'droidcam', 'mjpeg', 'add_camera'],
    ['http://192.168.1.50:81/stream', 'esp32-cam', 'mjpeg', 'add_camera'],
    ['http://pi.local:8080/?action=stream', 'mjpg-streamer', 'mjpeg', 'add_camera'],
    ['http://pi.local:8080/?action=snapshot', 'mjpg-streamer-snapshot', 'snapshot', 'add_camera'],
    ['rtsp://admin:pw@192.168.1.60:554/h264Preview_01_main', 'reolink', 'rtsp', 'needs_gateway'],
    ['rtsp://u:p@192.168.1.70:554/stream1', 'tapo', 'rtsp', 'needs_gateway'],
    ['rtsp://admin:pw@192.168.1.80/Streaming/Channels/101', 'hikvision', 'rtsp', 'needs_gateway'],
    ['rtsp://admin:pw@192.168.1.90/cam/realmonitor?channel=1&subtype=0', 'dahua', 'rtsp', 'needs_gateway'],
    ['http://192.168.1.95/axis-cgi/mjpg/video.cgi', 'axis', 'mjpeg', 'add_camera'],
    ['rtsp://u:p@192.168.1.100/videoMain', 'foscam', 'rtsp', 'needs_gateway'],
    ['rtsps://192.168.1.1:7441/abcDEF123?enableSrtp', 'unifi-protect', 'rtsp', 'needs_gateway'],
    ['https://go2rtc.example/api/stream.m3u8?src=door', 'go2rtc', 'hls', 'add_camera'],
    ['https://mtx.example:8888/door/index.m3u8', 'mediamtx', 'hls', 'add_camera'],
    ['https://ha.example/api/camera_proxy_stream/camera.front?token=abc', 'home-assistant', 'mjpeg', 'add_camera'],
    ['https://frigate.example/api/door/latest.jpg', 'frigate', 'snapshot', 'add_camera'],
  ])('%s is recognised as %s', (url, preset, format, action) => {
    const r = d(url);
    expect(r.camera?.presetId).toBe(preset);
    expect(r.format).toBe(format);
    expect(r.action).toBe(action);
    expect(r.family).toBe('camera');
    expect(r.camera!.steps.length).toBeGreaterThan(0);
  });

  it('warns that http cameras are blocked on an https page, but not on http or loopback', () => {
    expect(d('http://192.168.1.20:8080/video').requirements.some((x) => x.level === 'blocker' && /https/.test(x.text))).toBe(true);
    expect(detectLink('http://192.168.1.20:8080/video', { ...ctx, pageProtocol: 'http:' }).requirements.some((x) => x.level === 'blocker')).toBe(false);
    expect(d('http://localhost:8080/video').requirements.some((x) => x.level === 'blocker')).toBe(false);
  });

  it('is honest about cloud-only brands', () => {
    for (const url of ['https://ring.com/share/abc', 'https://home.nest.com/camera/1', 'https://my.arlo.com/#/cameras', 'https://app.wyze.com/live']) {
      const r = d(url);
      expect(r.family).toBe('camera');
      expect(r.action).toBe('needs_gateway');
      expect(r.recordable).toBe('no');
      expect(r.requirements.some((x) => x.level === 'blocker')).toBe(true);
    }
  });

  it('reports recordability by transport', () => {
    expect(d('https://go2rtc.example/api/stream.m3u8?src=door').recordable).toBe('yes');
    expect(d('https://cam.example/video.mjpg').recordable).toBe('maybe');
    expect(d('rtsp://u:p@10.0.0.9/stream1').recordable).toBe('maybe');
  });

  it('hides nothing about credentials but flags them', () => {
    const r = d('rtsp://admin:hunter2@192.168.1.60/h264Preview_01_main');
    expect(r.hasCredentials).toBe(true);
    expect(r.requiresAuth).toBe(true);
  });
});

describe('embeds', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?t=10', 'youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://www.youtube.com/live/dQw4w9WgXcQ', 'youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://m.youtube.com/shorts/dQw4w9WgXcQ', 'youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv/live', 'youtube', 'https://www.youtube-nocookie.com/embed/live_stream?channel=UCabcdefghijklmnopqrstuv'],
    ['https://www.twitch.tv/somestreamer', 'twitch', 'https://player.twitch.tv/?channel=somestreamer&parent=tvmate.example'],
    ['https://www.twitch.tv/videos/123456789', 'twitch', 'https://player.twitch.tv/?video=v123456789&parent=tvmate.example'],
    ['https://vimeo.com/76979871', 'vimeo', 'https://player.vimeo.com/video/76979871'],
    ['https://vimeo.com/76979871/abcdef1234', 'vimeo', 'https://player.vimeo.com/video/76979871'],
  ])('%s embeds as %s', (url, provider, prefix) => {
    const r = d(url);
    expect(r.action).toBe('embed');
    expect(r.embed?.provider).toBe(provider);
    expect(r.embed?.embedUrl.startsWith(prefix)).toBe(true);
    expect(r.recordable).toBe('no');
    expect(r.format).toBe('embed');
  });

  it('only ever produces embed addresses the CSP allows', () => {
    const allowed = ['https://www.youtube-nocookie.com/', 'https://player.twitch.tv/', 'https://player.vimeo.com/'];
    for (const url of ['https://youtu.be/dQw4w9WgXcQ', 'https://www.twitch.tv/abc', 'https://vimeo.com/123']) {
      expect(allowed.some((a) => d(url).embed!.embedUrl.startsWith(a))).toBe(true);
    }
  });

  it('explains links it cannot embed instead of guessing', () => {
    const r = d('https://www.youtube.com/@somechannel/live');
    expect(r.action).toBe('choose');
    expect(r.summary).toMatch(/watch\?v=|\/live\//);
    expect(d('https://www.twitch.tv/directory').action).toBe('choose');
  });

  it('puts the page host in the Twitch parent', () => {
    expect(detectLink('https://twitch.tv/abc', { pageHost: 'my.app', pageProtocol: 'https:' }).embed!.embedUrl).toContain('parent=my.app');
  });
});

describe('share pages', () => {
  it('rewrites GitHub, Gist, Pastebin, Dropbox and Drive to the file itself', () => {
    expect(rewriteKnownHost(new URL('https://github.com/u/r/blob/main/lists/tv.m3u'))!.url).toBe('https://raw.githubusercontent.com/u/r/main/lists/tv.m3u');
    expect(rewriteKnownHost(new URL('https://gist.github.com/u/abc123'))!.url).toBe('https://gist.githubusercontent.com/u/abc123/raw');
    expect(rewriteKnownHost(new URL('https://pastebin.com/AbCd1234'))!.url).toBe('https://pastebin.com/raw/AbCd1234');
    expect(rewriteKnownHost(new URL('https://www.dropbox.com/s/xyz/video.mp4?dl=0'))!.url).toBe('https://dl.dropboxusercontent.com/s/xyz/video.mp4');
    const drive = rewriteKnownHost(new URL('https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view?usp=sharing'))!;
    expect(drive.url).toBe('https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMn');
    expect(drive.caution).toMatch(/refuses to stream/);
    expect(rewriteKnownHost(new URL('https://example.com/a.m3u8'))).toBeNull();
  });

  it('reports the rewrite and detects the real format afterwards', () => {
    const r = d('https://github.com/u/r/blob/main/tv.m3u');
    expect(r.rewrite?.to).toBe('https://raw.githubusercontent.com/u/r/main/tv.m3u');
    expect(r.action).toBe('import_playlist');
    expect(r.url).toBe('https://raw.githubusercontent.com/u/r/main/tv.m3u');
  });
});

describe('playlists and guides', () => {
  it.each([
    ['https://x.example/list.m3u', 'm3u_playlist'],
    ['https://x.example/radio.pls', 'pls_playlist'],
    ['https://x.example/radio.xspf', 'xspf_playlist'],
    ['https://x.example/radio.asx', 'asx_playlist'],
  ])('%s imports as %s', (url, format) => {
    const r = d(url);
    expect(r.action).toBe('import_playlist');
    expect(r.format).toBe(format);
    expect(r.recordable).toBe('no');
  });

  it('routes guides and provider addresses to the right place', () => {
    expect(d('https://x.example/guide.xml').action).toBe('import_guide');
    expect(d('https://p.example:8080/get.php?username=a&password=b&type=m3u_plus').action).toBeDefined();
    expect(d('https://p.example/player_api.php?username=a&password=b').action).toBe('add_provider');
  });
});

describe('PLS, XSPF and ASX parsing', () => {
  it('reads PLS in order, with and without titles', () => {
    const e = parsePls('[playlist]\nFile2=http://b.example/s\nTitle2=Beta\nFile1=http://a.example/s\nNumberOfEntries=2\n');
    expect(e).toEqual([
      { url: 'http://a.example/s', title: 'http://a.example/s' },
      { url: 'http://b.example/s', title: 'Beta' },
    ]);
  });

  it('reads XSPF with entities and CDATA', () => {
    const e = parseXspf(`<playlist><trackList><track><location>http://a.example/s?x=1&amp;y=2</location><title><![CDATA[Rock & Roll]]></title></track><track><location>http://b.example/s</location></track></trackList></playlist>`);
    expect(e[0]).toEqual({ url: 'http://a.example/s?x=1&y=2', title: 'Rock & Roll' });
    expect(e[1].title).toBe('http://b.example/s');
  });

  it('reads ASX entries', () => {
    const e = parseAsx(`<asx version="3"><entry><title>One</title><ref href="mms://x"/><ref href="http://a.example/1"/></entry></asx>`);
    expect(e.length).toBe(1);
    expect(e[0].title).toBe('One');
  });

  it('drops addresses a browser app cannot use and converts to M3U', () => {
    const entries = parsePlaylist('pls', '[playlist]\nFile1=C:\\music\\a.mp3\nFile2=https://ok.example/s\nTitle2=Ok, Station\n');
    expect(entries).toEqual([{ url: 'https://ok.example/s', title: 'Ok, Station' }]);
    const m3u = entriesToM3u(entries, 'Radio');
    expect(m3u).toContain('#EXTM3U');
    expect(m3u).toContain('group-title="Radio",Ok  Station');
    expect(m3u).toContain('https://ok.example/s');
  });
});

describe('a bare provider address', () => {
  it('is offered as a sign-in, with or without the scheme or a port', () => {
    for (const address of ['http://sony.example', 'gill.example', 'http://tv.example:8080/']) {
      expect(d(address)).toMatchObject({ family: 'provider', action: 'add_provider' });
    }
  });
  it('leaves camera-style IP addresses and real paths alone', () => {
    expect(d('http://192.168.1.20:8080').family).not.toBe('provider');
    expect(d('http://tv.example/watch').family).not.toBe('provider');
  });
});
