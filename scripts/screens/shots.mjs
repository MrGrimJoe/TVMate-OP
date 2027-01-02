// A picture of every screen, filled with made-up data. Run after `bun run build && bunx vite preview`.
import { mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { chromium, webkit } from 'playwright';

const APP = process.env.APP || 'http://localhost:4173';
const OUT = process.env.OUT || 'shots';
const DATA = 'http://localhost:8099';

const names = { News: ['City News', 'World 24', 'Market Watch'], Sports: ['Match Day', 'Arena HD'], Kids: ['Toon Time', 'Puzzle Club'] };
const films = ['The Long Harbour', 'Paper Satellites', 'Quiet Orchard', 'Night Ferry', 'Glass Summit', 'Second Lantern'];
const art = (t, w, h) => `${DATA}/art/${w}x${h}/${encodeURIComponent(t)}.svg`;
let list = '#EXTM3U\n', n = 0;
const add = (attrs, name, file) => { list += `#EXTINF:-1 ${attrs},${name}\n${DATA}/${file}\n`; };
for (const [g, all] of Object.entries(names)) for (const c of all) add(`tvg-id="c${n}" tvg-logo="${art(c, 200, 200)}" group-title="${g}"`, c, `live/${n++}.webm`);
films.forEach((f, i) => add(`tvg-logo="${art(f, 300, 450)}" group-title="Movies"`, f, `movie/${i}.webm`));
for (const s of ['Harbour Lights', 'The Cartographers']) for (let e = 1; e <= 4; e++) add(`tvg-logo="${art(s, 300, 450)}" group-title="Series"`, `${s} S01E0${e}`, `series/${s.length}${e}.webm`);

const stamp = (ms) => new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
const hour = Math.floor(Date.now() / 36e5) * 36e5;
let guide = '<?xml version="1.0"?><tv>';
for (let c = 0; c < n; c++) {
  guide += `<channel id="c${c}"><display-name>c${c}</display-name></channel>`;
  ['Morning Brief', 'Studio Hour', 'Field Report', 'Late Edition', 'Night Replay', 'Week Ahead'].forEach((t, i) => {
    guide += `<programme channel="c${c}" start="${stamp(hour + (i - 1) * 36e5)}" stop="${stamp(hour + i * 36e5)}"><title>${t}</title><desc>A made-up programme.</desc></programme>`;
  });
}
guide += '</tv>';

const clip = readFileSync(new URL('./demo.webm', import.meta.url));
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (/^\/(live|movie|series)\//.test(req.url)) {
    res.setHeader('Content-Type', 'video/webm');
    return res.end(clip);
  }
  const art = req.url.match(/^\/art\/(\d+)x(\d+)\/(.*)\.svg/);
  if (art) {
    const [, w, h, t] = art, hue = [...t].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="hsl(${hue} 45% 32%)"/><text x="50%" y="55%" fill="#fff" font-size="${w / 11}" font-family="sans-serif" text-anchor="middle">${decodeURIComponent(t)}</text></svg>`);
  }
  res.end(req.url.startsWith('/list') ? list : req.url.startsWith('/guide') ? guide : '');
}).listen(8099);

const devices = [
  ['iphone', webkit, { width: 390, height: 844 }], ['iphone-landscape', webkit, { width: 844, height: 390 }],
  ['ipad', webkit, { width: 1024, height: 1366 }], ['android', chromium, { width: 412, height: 915 }],
  ['tv-web', chromium, { width: 1920, height: 1080 }],
].filter(([d]) => !process.env.ONLY || process.env.ONLY === d);
const sections = ['home', 'live', 'guide', 'vod', 'series', 'cameras', 'recordings', 'add', 'favorites', 'sources', 'settings'];
const settingsPages = ['Appearance', 'Profiles', 'Playback', 'Parental lock', 'Privacy and saved passwords', 'Google Drive', 'Sync', 'About and storage'];
const missed = [];

for (const [device, engine, viewport] of devices) {
  mkdirSync(`${OUT}/${device}`, { recursive: true });
  const browser = await engine.launch(engine === chromium ? { executablePath: process.env.CHROME || undefined, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } : {});
  const page = await (await browser.newContext({ viewport, serviceWorkers: 'block', reducedMotion: 'reduce' })).newPage();
  await page.route('**/api.demo.invalid/**', (route) => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
    json: { installId: 'demo-install', invitation: { provider: { id: 'demo', name: 'Demo Provider' }, dataSharing: { fields: [] }, expiresAt: Date.now() + 864e5 } },
  }));
  let count = 0;
  const shot = async (name) => { await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}/${device}/${String(++count).padStart(2, '0')}-${name}.png` }); };
  const open = async (section) => { await page.goto(`${APP}/?section=${section}`); await page.waitForTimeout(1200); };
  /** A screen reached by pressing things. A missing control is reported, and fails the run at the end. */
  const step = async (section, name, ...presses) => {
    try {
      await open(section);
      for (const p of presses) await p().click({ timeout: 4000 });
      await shot(name);
    } catch { missed.push(`${device}: ${name}`); }
  };
  const text = (t) => () => page.getByText(t, { exact: true }).locator('visible=true').first();

  await page.goto(APP);
  await page.waitForTimeout(1500);
  await shot('welcome');
  await page.evaluate(([url, xmltvUrl]) => new Promise((done, fail) => {
    const req = indexedDB.open('tvmate_op_db');
    req.onsuccess = () => {
      const tx = req.result.transaction('sources', 'readwrite');
      tx.objectStore('sources').put({ id: 'demo', name: 'Demo TV', type: 'm3u', enabled: true, isDefault: true, profileIds: [], url, xmltvUrl, status: { connected: false } });
      tx.oncomplete = done; tx.onerror = fail;
    };
  }), [`${DATA}/list.m3u`, `${DATA}/guide.xml`]);
  await open('home');
  await page.waitForTimeout(6000);

  for (const s of sections.filter((x) => x !== 'home')) await step(s, s);
  await step('live', 'home', text('Home'));
  await step('cameras', 'camera-setup', () => page.getByRole('button', { name: 'Add Camera' }));
  await step('sources', 'connection-manual', text('Enter details manually'));
  await step('sources', 'connection-details', text('Demo TV'));
  await step('vod', 'film-player', () => page.getByText(films[0]).locator('visible=true').first(), text('Play Movie'));
  await step('series', 'episode-player', () => page.getByText('Harbour Lights').locator('visible=true').first(), text('Play S1E1'));
  for (const p of settingsPages) await step('settings', `settings-${p.toLowerCase().replaceAll(' ', '-')}`, text(p));
  await step('live', 'customise-home', text('Home'), () => page.getByRole('button', { name: 'Customize Home' }));
  await step('home', 'search', () => page.getByRole('button', { name: 'Search library' }).locator('visible=true').first());
  await step('live', 'channel-selected', text('City News'));
  await step('vod', 'movie-details', () => page.getByText(films[0]).locator('visible=true').first());
  await step('series', 'series-details', () => page.getByText('Harbour Lights').locator('visible=true').first());
  for (const tab of ['Uploads', 'Activity', 'Backup']) await step('recordings', `recordings-${tab.toLowerCase()}`, () => page.getByRole('tab', { name: tab }));
  // The player: controls, then each panel over them.
  const film = () => page.getByText(films[0]).locator('visible=true').first();
  const button = (name) => () => page.getByRole('button', { name }).locator('visible=true').first();
  const wake = () => () => ({ click: async () => { await page.waitForTimeout(1500); await page.mouse.move(100, 200); await page.mouse.move(160, 240); } });
  await step('vod', 'player-controls', film, text('Play Movie'), wake());
  await step('vod', 'player-captions', film, text('Play Movie'), wake(), button('Audio and subtitles'));
  await step('vod', 'player-settings', film, text('Play Movie'), wake(),
    // The navigation has Settings buttons too; only the player's is labelled with aria-label.
    () => page.locator('button[aria-label="Settings"]').locator('visible=true').first());
  await step('add', 'qr-scanner', button('Scan a QR code'));
  await step('sources', 'send-to-tv', text('Forward connection'));
  await page.goto(`${APP}/i/${'demo'.repeat(6)}`);
  await shot('provider-invitation');
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${APP}/?tv=1&section=sources`);
  await page.waitForTimeout(1500);
  try { await text('Log in with phone')().click({ timeout: 4000 }); await shot('tv-login'); } catch (e) { console.log(e.message); missed.push(`${device}: tv-login`); }
  try {
    await open('settings');
    await text('Parental lock')().click();
    await page.getByPlaceholder('Choose a PIN').fill('2468');
    await page.getByPlaceholder('Repeat PIN').fill('2468');
    await text('Save PIN')().click();
    await page.waitForTimeout(1000);
    await open('settings');
    await text('Parental lock')().click({ timeout: 4000 });
    await shot('parental-locked');
  } catch (e) { console.log(e.message); missed.push(`${device}: parental-locked`); }
  await browser.close();
}
server.close();
if (missed.length) { console.error('Screens not captured:\n' + missed.join('\n')); process.exit(1); }
