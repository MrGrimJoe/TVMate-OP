import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const headers = readFileSync('public/_headers', 'utf8');
const html = readFileSync('index.html', 'utf8');

function csp(): Map<string, string> {
  const line = headers.split('\n').find((l) => l.trim().startsWith('Content-Security-Policy:'));
  expect(line, 'a Content-Security-Policy header must be set').toBeTruthy();
  const out = new Map<string, string>();
  for (const part of line!.replace(/^\s*Content-Security-Policy:\s*/, '').split(';')) {
    const [name, ...value] = part.trim().split(/\s+/);
    if (name) out.set(name, value.join(' '));
  }
  return out;
}

describe('Content-Security-Policy', () => {
  it('locks scripts to this origin with no inline or eval escape hatches', () => {
    const p = csp();
    expect(p.get('script-src')).toBe("'self'");
    expect(headers).not.toMatch(/unsafe-eval/);
    expect(p.get('script-src')).not.toMatch(/unsafe-inline/);
  });

  it('forbids plugins, base-tag hijacking and framing', () => {
    const p = csp();
    expect(p.get('object-src')).toBe("'none'");
    expect(p.get('base-uri')).toBe("'self'");
    expect(p.get('frame-ancestors')).toBe("'none'");
    expect(p.get('form-action')).toBe("'self'");
  });

  it('stays open where the app has to reach arbitrary streams and providers', () => {
    const p = csp();
    expect(p.get('connect-src')).toContain('*');
    expect(p.get('media-src')).toContain('*');
    expect(p.get('img-src')).toContain('*');
  });

  it('only allows the three embed players in frames', () => {
    expect(csp().get('frame-src')!.split(' ').sort()).toEqual([
      'https://player.twitch.tv',
      'https://player.vimeo.com',
      'https://www.youtube-nocookie.com',
    ]);
  });

  it('keeps the sign-in popup working', () => {
    expect(headers).toMatch(/Cross-Origin-Opener-Policy: same-origin-allow-popups/);
  });
});

describe('index.html under that policy', () => {
  it('has no inline scripts (they would be blocked)', () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    for (const [, attrs, body] of scripts) {
      expect(attrs, 'every script must be external').toMatch(/\bsrc=/);
      expect(body.trim()).toBe('');
    }
  });

  it('has no inline event handlers', () => {
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
  });
});
