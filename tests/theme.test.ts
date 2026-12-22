import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('light theme coverage', () => {
  it('has a generated stylesheet that is up to date with the utilities the components use', () => {
    const before = readFileSync('src/theme-light.css', 'utf8');
    execFileSync('node', ['scripts/gen-light-theme.mjs'], { stdio: 'pipe' });
    const after = readFileSync('src/theme-light.css', 'utf8');
    expect(after, 'run `node scripts/gen-light-theme.mjs` and commit src/theme-light.css').toBe(before);
  });

  it('gives every white-alpha utility in the source a light counterpart', () => {
    const css = readFileSync('src/theme-light.css', 'utf8');
    const used = execFileSync('grep', ['-rhoE', '(hover:)?(bg|border|divide)-white/(\\[[0-9.]+\\]|[0-9]+)', 'src', '--include=*.tsx'], { encoding: 'utf8' })
      .split('\n').filter(Boolean);
    for (const token of new Set(used)) expect(css, token).toContain(`[class~="${token}"]`);
  });

  it('defines readable label colours: label, label-2 and label-3 meet 4.5:1 on every light surface', () => {
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const css = readFileSync('src/theme-light.css', 'utf8');
    const get = (name: string) => new RegExp(`--color-${name}: (#[0-9a-f]{6})`).exec(css.split("[data-force-dark]")[0])![1];
    for (const surface of ['canvas', 'inset', 'surface', 'elevated', 'hover']) {
      for (const text of ['label', 'label-2', 'label-3', 'accent-text']) {
        expect(ratio(get(text), get(surface)), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(ratio('#ffffff', get('accent'))).toBeGreaterThanOrEqual(4.5); // white on the accent button
  });
});
