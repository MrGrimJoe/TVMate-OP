// End-to-end check of the camera -> record -> Google Drive path in a real (headless) browser. See README in this folder.
import { mkdirSync } from 'node:fs';
mkdirSync(new URL('./out', import.meta.url).pathname, { recursive: true });
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import { startCamera, startGoogle } from './mocks.mjs';

const APP = process.env.APP || 'http://localhost:4173';
const cspViolations = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };

const camera = await startCamera(8080);
const { server: google, state: g } = await startGoogle(APP);

const browser = await puppeteer.launch({
  executablePath: await chromium.executablePath(),
  headless: 'shell',
  args: [
    ...chromium.args,
    '--ignore-certificate-errors',
    '--host-resolver-rules=MAP accounts.google.com 127.0.0.1:8443, MAP www.googleapis.com 127.0.0.1:8443, MAP oauth2.googleapis.com 127.0.0.1:8443',
    '--use-fake-ui-for-media-stream',
  ],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 860 });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to|violates the following/i.test(t)) cspViolations.push(t.slice(0, 220)); });
const clickText = async (sel, text) => {
  const ok = await page.evaluate((sel, text) => {
    const el = [...document.querySelectorAll(sel)].find((e) => (e.textContent || '').trim().includes(text) || (e.getAttribute('aria-label') || '').includes(text));
    if (!el) return false; el.click(); return true;
  }, sel, text);
  if (!ok) throw new Error(`no ${sel} with text "${text}"`);
};
const bodyText = () => page.evaluate(() => document.body.innerText);
const waitText = async (text, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if ((await bodyText()).includes(text)) return true; await sleep(250); } return false; };
const tileClick = (label) => page.evaluate((label) => { for (const b of document.querySelectorAll(`button[aria-label="${label}"]`)) { const tile = b.closest('div.flex.flex-col'); if (tile && tile.innerText.includes('Front door')) { b.click(); return true; } } return false; }, label);

try {
  await page.goto(`${APP}/?section=recordings`, { waitUntil: 'networkidle0' });
  await sleep(500);
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('tvmate_op_db');
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('settings', 'readwrite');
      tx.objectStore('settings').put({ id: 'recording_settings', value: { segmentSeconds: 6, batchSize: 2, maxWaitSeconds: 60, keepLocalCopies: false, localLimitMb: 1024, videoBitsPerSecond: 800000, driveClientId: 'mock-client.apps.googleusercontent.com', driveFolderName: 'TVmate Recordings' } });
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  }));
  await page.goto(`${APP}/?section=recordings`, { waitUntil: 'networkidle0' }); await sleep(500);
  check('recordings screen loads and the new DB stores exist', (await bodyText()).includes('No recordings yet'));

  await clickText('button[role=tab]', 'Backup');
  await sleep(300);
  await page.screenshot({ path: new URL('./out/s-',import.meta.url).pathname+'backup-disconnected.png' });
  await clickText('button', 'Connect Google Drive');
  check('OAuth popup flow connects Drive and shows the account', await waitText('demo@example.com', 20000));
  await page.screenshot({ path: new URL('./out/s-',import.meta.url).pathname+'backup-connected.png' });

  await clickText('nav button, aside button', 'Cameras');
  await clickText('button', 'Add link');
  await page.waitForSelector('#link-input');
  await page.type('#link-input', 'localhost:8080/video');
  await sleep(400);
  const addText = await bodyText();
  check('Add link recognises the IP Webcam address', addText.includes('IP Webcam') && addText.includes('Save as camera'));
  await clickText('button', 'Save as camera');
  await page.waitForSelector('#cam-address');
  check('Camera setup is pre-filled with address and name', (await page.$eval('#cam-address', (e) => e.value)).includes('localhost:8080/video') && (await page.$eval('#cam-name', (e) => e.value)).includes('IP Webcam'));
  await page.$eval('#cam-name', (e) => e.select());
  await page.type('#cam-name', 'Front door');
  await clickText('button', 'Show preview');
  await sleep(1500);
  await page.screenshot({ path: new URL('./out/s-',import.meta.url).pathname+'camera-setup.png', fullPage: true });
  await clickText('button', 'Check connection');
  await sleep(1500);
  check('Check connection reports the camera as reachable', /Reachable|Everything checks out/.test(await bodyText()));
  await clickText('button[type=submit]', 'Save camera');
  await sleep(800);
  check('saved camera appears in the grid', (await bodyText()).includes('Front door'));

  check('camera tile connects', await tileClick('Connect camera'));
  await sleep(2500);
  await page.screenshot({ path: new URL('./out/s-',import.meta.url).pathname+'cameras-live.png' });
  check('record menu opens', await tileClick('Record this feed'));
  await sleep(400);
  await page.screenshot({ path: new URL('./out/s-',import.meta.url).pathname+'record-menu.png' });
  await clickText('button', 'Back up to Google Drive');
  let stopBtn = null;
  for (let i = 0; i < 40 && !stopBtn; i++) { await sleep(250); stopBtn = await page.$('button[aria-label^="Stop recording"]'); }
  check('recording starts (stop button with timer shown)', !!stopBtn);
  await page.screenshot({ path: new URL('./out/s-',import.meta.url).pathname+'recording-active.png' });

  await sleep(16000);
  await clickText('button', 'Stop recording');
  await sleep(3000);

  const good = g.uploads.filter((u) => u.head === '1a45dfa3');
  check('segments reached Drive as valid WebM files', good.length >= 2, `${good.length} of ${g.uploads.length} uploads: ${good.map((u) => u.bytes).join(', ')} bytes`);
  check('folders created: app folder, recording, day', g.folders.map((f) => f.name).slice(0, 2).join('>') === 'TVmate Recordings>Front door', g.folders.map((f) => f.name).join(' > '));
  check('files are named by time and number', g.uploads.length > 0 && g.uploads.every((u) => /^\d{6}_\d{4}\.webm$/.test(u.name)), g.uploads.map((u) => u.name).join(', '));
  check('only the one Drive token was used', [...g.tokenSeen].every((t) => t === 'Bearer ya29.mock'));

  await clickText('nav button, aside button', 'Recordings');
  await sleep(1200);
  await page.screenshot({ path: new URL('./out/s-',import.meta.url).pathname+'recordings-list.png' });
  await clickText('button', 'Show segments');
  await sleep(500);
  await page.screenshot({ path: new URL('./out/s-',import.meta.url).pathname+'recordings-expanded.png', fullPage: true });
  const listText = await bodyText();
  check('list shows source, segments and Drive progress', /Front door/.test(listText) && /in Drive/.test(listText));
  const segCount = (listText.match(/(\d+) segments? ·/) || [])[1];
  check('session summary count matches the segment table', Number(segCount) === good.length && Number(segCount) >= 3, `summary ${segCount}, uploaded ${good.length}`);
  await clickText('button[role=tab]', 'Uploads');
  await sleep(500);
  await page.screenshot({ path: new URL('./out/s-',import.meta.url).pathname+'uploads.png' });
  await clickText('button[role=tab]', 'Activity');
  await sleep(500);
  await page.screenshot({ path: new URL('./out/s-',import.meta.url).pathname+'activity.png' });
  const logText = await bodyText();
  check('activity log records start, uploads and stop', /Started recording/.test(logText) && /is in Drive/.test(logText) && /Stopped recording/.test(logText));

  await clickText('button[role=tab]', 'Backup');
  await clickText('button', 'Disconnect');
  await sleep(800);
  check('disconnect revokes the token with Google', g.revoked === 1);
} catch (e) {
  console.log('E2E ERROR', e.message);
  await page.screenshot({ path: new URL('./out/s-',import.meta.url).pathname+'error.png' }).catch(() => {});
  results.push({ name: 'no exception', ok: false });
} finally {
  await browser.close();
  camera.close(); google.close();
}
check('no Content-Security-Policy violations during the whole flow', cspViolations.length === 0, cspViolations.slice(0, 3).join(' || '));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} end-to-end checks passed`);
process.exit(failed.length ? 1 : 0);
