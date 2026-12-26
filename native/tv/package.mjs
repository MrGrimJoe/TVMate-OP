// After `vite build --mode tv`: makes dist-tv loadable from local files and adds the TV manifests.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const html = readFileSync('dist-tv/index.html', 'utf8');
const script = html.match(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
if (!script) throw new Error('Entry script not found');
const page = html.replace(script[0], '').replace(/ crossorigin/g, '');

for (const brand of ['tizen', 'webos']) {
  const out = `out/tv/${brand}`;
  mkdirSync(out, { recursive: true });
  cpSync('dist-tv', out, { recursive: true });
  cpSync(`native/tv/${brand}`, out, { recursive: true });
  cpSync('public/pwa-192x192.png', `${out}/icon.png`);
  const extra = brand === 'tizen' ? '<script src="$WEBAPIS/webapis/webapis.js"></script>' : '';
  writeFileSync(`${out}/index.html`, page.replace('</body>', () => `${extra}<script src="${script[1]}"></script></body>`));
}
