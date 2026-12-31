// End-to-end check of the gallery and video editor in a real (headless) browser. Needs ffmpeg. See README.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';

const APP = process.env.APP || 'http://localhost:4173';
const out = new URL('./out/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const ff = (...args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
// Red for 4 s with a tone, a silent blue portrait clip, and a green photo.
ff('-f', 'lavfi', '-i', 'color=red:s=640x360:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=440:d=4', '-c:v', 'libvpx', '-c:a', 'libopus', '-shortest', `${out}red.webm`);
ff('-f', 'lavfi', '-i', 'color=blue:s=360x640:r=24:d=2', '-c:v', 'libvpx-vp9', `${out}blue.webm`);
ff('-f', 'lavfi', '-i', 'color=green:s=800x600', '-frames:v', '1', `${out}green.png`);

const spawnLog = (args) => spawnSync('ffmpeg', args, { encoding: 'utf8' }).stderr;

const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: await chromium.executablePath(), headless: 'shell',
  args: [...chromium.args, '--ignore-certificate-errors', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (/Content Security Policy|violates the following/i.test(m.text())) errors.push(m.text()); });

const click = async (text, sel = 'button') => {
  await page.waitForFunction((sel, text) => [...document.querySelectorAll(sel)].some((e) => !e.disabled && ((e.getAttribute('aria-label') || e.textContent || '').trim() === text)), { timeout: 30000 }, sel, text);
  await page.evaluate((sel, text) => [...document.querySelectorAll(sel)].find((e) => !e.disabled && (e.getAttribute('aria-label') || e.textContent || '').trim() === text).click(), sel, text);
};
const waitText = (text, ms = 60000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: ms }, text).then(() => true, () => false);
const range = (label, value) => page.evaluate((label, value) => {
  const el = [...document.querySelectorAll('input[type=range]')].find((e) => e.closest('label')?.innerText.startsWith(label) || e.getAttribute('aria-label') === label);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(value));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, label, value);
const centre = () => page.evaluate(() => {
  const c = document.querySelector('canvas[aria-label=Preview]');
  return c ? [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data.slice(0, 3)] : null;
});

/** Reads the newest gallery file back out of the app. */
const newest = () => page.evaluate(async () => {
  const db = await new Promise((r) => { const q = indexedDB.open('tvmate_op_db'); q.onsuccess = () => r(q.result); });
  const get = (store) => new Promise((r) => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => r(q.result); });
  const item = (await get('gallery_items')).sort((a, b) => b.addedAt - a.addedAt)[0];
  const blob = (await get('gallery_blobs')).find((b) => b.id === item.id).blob;
  const data = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(blob); });
  return { item: { ...item, poster: undefined }, data };
});

try {
  await page.goto(APP, { waitUntil: 'networkidle0' });
  await click('Edit videos and photos on this device');
  check('the welcome screen opens an empty gallery', await waitText('Nothing here yet'));
  const input = await page.waitForSelector('input[type=file]');
  await input.uploadFile(`${out}red.webm`, `${out}blue.webm`, `${out}green.png`);
  await page.waitForFunction(() => document.querySelectorAll('img[src^="data:image/jpeg"]').length === 3, { timeout: 30000 });
  check('two videos and a photo are added with thumbnails', true);
  await page.screenshot({ path: `${out}gallery.png` });

  await click('Open red.webm');
  await page.waitForFunction(() => (document.querySelector('[role=dialog] video')?.currentTime ?? 0) > 0.3, { timeout: 15000 });
  check('a video plays in the viewer', true);
  await click('Close');

  await click('Select');
  for (const n of ['red.webm', 'blue.webm', 'green.png']) await click(`Select ${n}`);
  await click('Edit 3 together');
  await page.waitForFunction(() => document.querySelectorAll('ol[aria-label=Timeline] li').length === 3, { timeout: 30000 });
  await sleep(1200);
  let px = await centre();
  check('preview shows the first clip', px && px[0] > 180 && px[2] < 80, JSON.stringify(px));

  await click('Play');
  await sleep(1500);
  const moved = await page.$eval('input[aria-label=Position]', (e) => Number(e.value));
  check('playback advances', moved > 0.6, `${moved.toFixed(2)} s`);
  await click('Pause');

  // Trim red to 1..3 s, then twice as fast: 1 s. Blue is 2 s, the photo 2 s: 5 s in all.
  await click('Clip 1: red.webm, 4.0 seconds');
  await range('Starts at', 1);
  await range('Ends at', 3);
  await click('Speed & sound', 'button[role=tab]');
  await click('2×');
  await click('Clip 3: green.png, 4.0 seconds');
  await click('Trim', 'button[role=tab]');
  await range('Show photo for', 2);
  await click('Frame', 'button[role=tab]');
  await click('1:1');
  await click('Text', 'button[role=tab]');
  await page.type('input[aria-label=Caption]', 'Hello from the editor');
  await range('Position', 2);
  await sleep(1500);
  px = await centre();
  check('preview follows the playhead into the second clip', px && px[2] > 180 && px[0] < 80, JSON.stringify(px));
  await page.screenshot({ path: `${out}editor.png` });

  const t0 = Date.now();
  await click('Export video');
  check('export finishes', await waitText('Your video is ready', 180000), `${((Date.now() - t0) / 1000).toFixed(1)} s of work`);
  await click('Add to gallery');
  check('the result is added to the gallery', await waitText('In your gallery'));

  const { item, data } = await newest();
  const file = `${out}result.${item.name.split('.').pop()}`;
  writeFileSync(file, Buffer.from(data, 'base64'));
  const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file]));
  const v = info.streams.find((s) => s.codec_type === 'video');
  const a = info.streams.find((s) => s.codec_type === 'audio');
  const duration = Number(info.format.duration);
  check('the file is square', v.width === v.height, `${v.width}x${v.height} ${v.codec_name}`);
  check('the file lasts 5 s', Math.abs(duration - 5) < 0.15, `${duration.toFixed(3)} s`);
  check('the file has sound', !!a, a?.codec_name ?? '');

  const pixel = (at) => [...execFileSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'crop=2:2:iw/2:ih/3,format=rgb24', '-f', 'rawvideo', '-']).subarray(0, 3)];
  const [p1, p2, p3] = [pixel(0.5), pixel(2), pixel(4)];
  check('clips come out in order: red, blue, green', p1[0] > 180 && p2[2] > 180 && p3[1] > 90 && p3[0] < 80, JSON.stringify([p1, p2, p3]));
  const loudness = (from, len) => Number(/mean_volume: (-?[\d.]+)/.exec(spawnLog(['-ss', String(from), '-t', String(len), '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-']))?.[1]);
  const [tone, quiet] = [loudness(0.2, 0.6), loudness(1.5, 1)];
  check('tone under the first clip, silence after it', tone > -35 && quiet < -60, `${tone} dB then ${quiet} dB`);
  // A real MediaRecorder recording: no length or seek index in the file, which is the awkward case.
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 240;
    const g = c.getContext('2d');
    const recorder = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8' });
    const chunks = []; recorder.ondataavailable = (e) => chunks.push(e.data);
    const timer = setInterval(() => { g.fillStyle = `rgb(255,255,${Math.random() * 8})`; g.fillRect(0, 0, 320, 240); }, 33);
    recorder.start(500);
    await new Promise((r) => setTimeout(r, 3000));
    await new Promise((r) => { recorder.onstop = r; recorder.stop(); });
    clearInterval(timer);
    const blob = new Blob(chunks, { type: recorder.mimeType });
    const db = await new Promise((r) => { const q = indexedDB.open('tvmate_op_db'); q.onsuccess = () => r(q.result); });
    const tx = db.transaction(['rec_sessions', 'rec_segments', 'rec_blobs'], 'readwrite');
    const at = Date.now() - 3000;
    tx.objectStore('rec_sessions').put({ id: 'rec_e2e', title: 'Yellow camera', sourceKind: 'camera', sourceLabel: 'x', startedAt: at, endedAt: at + 3000, status: 'stopped', segmentSeconds: 60, mimeType: blob.type, segmentCount: 1, bytesTotal: blob.size, toDrive: false });
    tx.objectStore('rec_segments').put({ id: 'rec_e2e_0', sessionId: 'rec_e2e', index: 0, startedAt: at, endedAt: at + 3000, bytes: blob.size, mimeType: blob.type, status: 'local', attempts: 0 });
    tx.objectStore('rec_blobs').put({ id: 'rec_e2e_0', blob });
    await new Promise((r) => { tx.oncomplete = r; });
  });
  await page.goto(`${APP}/?section=recordings`, { waitUntil: 'networkidle0' });
  await click('Edit');
  await page.waitForFunction(() => document.querySelectorAll('ol[aria-label=Timeline] li').length === 1, { timeout: 30000 });
  await sleep(800);
  await range('Position', 2);
  await sleep(1200);
  px = await centre();
  check('a recording opens in the editor and can be scrubbed', px && px[0] > 180 && px[1] > 180 && px[2] < 80, JSON.stringify(px));
  await click('Export video');
  check('a recording exports', await waitText('Your video is ready', 120000));

  check('no page errors or CSP violations', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('the run completed', false, e.message);
  await page.screenshot({ path: `${out}failure.png` }).catch(() => {});
  console.log((await page.evaluate(() => document.body.innerText)).slice(0, 800), errors);
} finally {
  await browser.close();
  console.log(`${results.filter(Boolean).length}/${results.length} passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
}
