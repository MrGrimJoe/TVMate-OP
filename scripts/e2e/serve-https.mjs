// Serves dist/ over HTTPS and applies the real public/_headers rules, as Cloudflare Pages would.
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
const root = new URL('../../dist', import.meta.url).pathname;
const headerLines = fs.readFileSync(path.join(root, '_headers'), 'utf8').split('\n');
const headers = {};
for (const l of headerLines) { const m = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(l); if (m) headers[m[1]] = m[2]; }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
https.createServer({ key: fs.readFileSync(new URL('./certs/key.pem', import.meta.url)), cert: fs.readFileSync(new URL('./certs/cert.pem', import.meta.url)) }, (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'https://x').pathname);
  let file = path.join(root, p);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
  res.writeHead(200, { ...headers, 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(4443, () => console.log('https://localhost:4443 with headers:', Object.keys(headers).join(', ')));
