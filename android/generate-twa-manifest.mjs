// Fills android/twa-manifest.template.json from environment variables and writes android/twa-manifest.json.
// Usage: HOST=app.example.com PACKAGE_ID=com.example.tvmateop VERSION_CODE=1 node android/generate-twa-manifest.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(dir, '..', 'package.json'), 'utf8'));

const env = {
  HOST: process.env.HOST,
  PACKAGE_ID: process.env.PACKAGE_ID,
  VERSION_CODE: process.env.VERSION_CODE ?? '1',
  VERSION_NAME: process.env.VERSION_NAME ?? pkg.version,
  KEY_ALIAS: process.env.KEY_ALIAS ?? 'tvmateop',
};

const missing = ['HOST', 'PACKAGE_ID'].filter((k) => !env[k]);
if (missing.length) {
  console.error(`Missing required environment variable(s): ${missing.join(', ')}`);
  process.exit(1);
}
if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(env.PACKAGE_ID)) {
  console.error('PACKAGE_ID must look like com.example.app');
  process.exit(1);
}
if (/^https?:\/\//.test(env.HOST) || env.HOST.includes('/')) {
  console.error('HOST must be a bare domain such as app.example.com');
  process.exit(1);
}
if (!/^\d+$/.test(env.VERSION_CODE)) {
  console.error('VERSION_CODE must be an integer');
  process.exit(1);
}

let out = readFileSync(join(dir, 'twa-manifest.template.json'), 'utf8')
  .replaceAll('__HOST__', env.HOST)
  .replaceAll('__PACKAGE_ID__', env.PACKAGE_ID)
  .replaceAll('__VERSION_CODE__', env.VERSION_CODE)
  .replaceAll('__VERSION_NAME__', env.VERSION_NAME)
  .replaceAll('__KEY_ALIAS__', env.KEY_ALIAS);

JSON.parse(out); // fail loudly if substitution broke the JSON
writeFileSync(join(dir, 'twa-manifest.json'), out);
console.log(`Wrote android/twa-manifest.json for ${env.PACKAGE_ID} @ ${env.HOST} (v${env.VERSION_NAME}, code ${env.VERSION_CODE})`);
