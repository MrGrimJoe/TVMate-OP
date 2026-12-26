// Android signing keys. Needs keytool (any JDK) and a logged-in GitHub CLI (`gh auth login`).
//   node scripts/signing.mjs temp     throwaway key for testing
//   node scripts/signing.mjs replace  remove the throwaway key, install your permanent key
//   node scripts/signing.mjs remove   delete the signing secrets from GitHub
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const SECRETS = ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD'];
const gh = (args, input) => execFileSync('gh', args, { input, stdio: ['pipe', 'inherit', 'inherit'] });

function install(name) {
  const file = `.signing/${name}.keystore`;
  const note = `.signing/${name}.password.txt`;
  mkdirSync('.signing', { recursive: true });
  if (!existsSync(file)) {
    const password = randomBytes(24).toString('base64url');
    writeFileSync(note, password, { mode: 0o600 });
    execFileSync('keytool', ['-genkeypair', '-keystore', file, '-storetype', 'PKCS12', '-alias', 'tvmate',
      '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=TVmate OP',
      '-storepass:env', 'KS_PASS'], { env: { ...process.env, KS_PASS: password }, stdio: 'inherit' });
  }
  const password = readFileSync(note, 'utf8').trim();
  const values = [readFileSync(file).toString('base64'), password, 'tvmate', password];
  SECRETS.forEach((secret, i) => gh(['secret', 'set', secret], values[i]));
}

const command = process.argv[2];
if (command === 'temp') install('temp');
else if (command === 'replace') {
  install('release');
  rmSync('.signing/temp.keystore', { force: true });
  rmSync('.signing/temp.password.txt', { force: true });
  console.log('Permanent key installed. BACK UP the .signing folder somewhere private.');
} else if (command === 'remove') SECRETS.forEach((s) => gh(['secret', 'delete', s]));
else console.log('Usage: node scripts/signing.mjs temp|replace|remove');
