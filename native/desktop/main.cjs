const { app, BrowserWindow, ipcMain, net, protocol, shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ORIGIN = 'app://tvmate';
const WWW = path.join(__dirname, 'www');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const PLAYERS = {
  mpv: ['mpv', '/opt/homebrew/bin/mpv', '/usr/local/bin/mpv', 'C:\\Program Files\\mpv\\mpv.exe'],
  vlc: ['vlc', '/Applications/VLC.app/Contents/MacOS/VLC', 'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe', 'C:\\Program Files (x86)\\VideoLAN\\VLC\\vlc.exe'],
};

/** Uses an installed mpv or VLC, and resolves when its window closes. */
async function play({ url, startSeconds }) {
  const [address, suffix = ''] = url.split(/\|(.*)/s);
  if (!/^(https?|rtsps?|rtp|udp|rtmps?|srt|mms):/i.test(address)) throw new Error('Unsupported address.');
  const headers = new URLSearchParams(suffix);
  const agent = headers.get('User-Agent');
  const referer = headers.get('Referer');
  for (const [kind, paths] of Object.entries(PLAYERS)) {
    const mpv = kind === 'mpv';
    const args = mpv ? ['--fs', '--force-window=immediate'] : ['--fullscreen', '--play-and-exit'];
    if (agent) args.push(`${mpv ? '--user-agent' : '--http-user-agent'}=${agent}`);
    if (referer) args.push(`${mpv ? '--referrer' : '--http-referrer'}=${referer}`);
    if (startSeconds > 3) args.push(`${mpv ? '--start' : '--start-time'}=${Math.floor(startSeconds)}`);
    for (const bin of paths) {
      const started = await new Promise((resolve) => {
        const child = spawn(bin, [...args, address], { stdio: 'ignore' });
        child.once('error', () => resolve(false));
        child.once('exit', () => resolve(true));
      });
      if (started) return {};
    }
  }
  throw new Error('Install mpv or VLC to play this stream.');
}

const fs = require('node:fs/promises');
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska' };
const listed = new Set();

/** The newest files in the system Pictures and Videos folders. */
async function mediaList() {
  const items = [];
  for (const name of ['pictures', 'videos']) {
    const root = app.getPath(name);
    for (const relative of await fs.readdir(root, { recursive: true }).catch(() => [])) {
      const mime = TYPES[path.extname(relative).slice(1).toLowerCase()];
      if (!mime) continue;
      const id = path.join(root, relative);
      const info = await fs.stat(id).catch(() => null);
      if (info?.isFile() && info.size < 200e6) items.push({ id, folder: path.dirname(id) === root ? undefined : path.basename(path.dirname(id)), name: path.basename(id), mime, size: info.size, date: Math.round(info.mtimeMs) });
    }
  }
  items.sort((a, b) => b.date - a.date);
  items.length = Math.min(items.length, 200);
  items.forEach((i) => listed.add(i.id));
  return { items };
}

async function mediaRead({ media, offset }) {
  if (!listed.has(media)) throw new Error('Unknown file.');
  const file = await fs.open(media);
  try {
    const { bytesRead, buffer } = await file.read(Buffer.alloc(786432), 0, 786432, offset);
    return { data: buffer.subarray(0, bytesRead).toString('base64'), done: bytesRead < 786432 };
  } finally {
    await file.close();
  }
}

/** Reads only the start of a reply: a live stream never ends. */
async function head(res, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= limit) break;
  }
  return Buffer.concat(chunks);
}

async function request({ url, method, headers, body, limit }) {
  if (!/^https?:/i.test(url)) throw new Error('Unsupported address.');
  // Many IPTV panels refuse unfamiliar agents. A caller's own agent still wins.
  const sent = new Headers(headers);
  if (!sent.has('user-agent')) sent.set('user-agent', 'VLC/3.0.20 LibVLC/3.0.20');
  const res = await fetch(url, { method, headers: sent, body, signal: AbortSignal.timeout(90_000) });
  const out = Object.fromEntries(res.headers);
  delete out['content-encoding'];
  delete out['content-length'];
  return { status: res.status, headers: out, url: res.url, body: (limit ? await head(res, limit) : Buffer.from(await res.arrayBuffer())).toString('base64') };
}

ipcMain.on('bridge', async (event, raw) => {
  if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`)) return;
  const msg = JSON.parse(raw);
  const handlers = { hello: () => ({ isTv: process.argv.includes('--tv') }), fetch: request, play, mediaList, mediaRead, exit: () => app.quit() };
  let reply;
  try {
    reply = { id: msg.id, ok: true, data: await handlers[msg.type](msg) };
  } catch (error) {
    reply = { id: msg.id, ok: false, error: msg.type === 'play' ? error.message : 'Network request failed' };
  }
  if (!event.sender.isDestroyed()) event.sender.send('bridge', JSON.stringify(reply));
});

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const file = path.join(WWW, decodeURIComponent(new URL(req.url).pathname));
    const inside = file.startsWith(WWW + path.sep) && path.extname(file);
    return net.fetch(pathToFileURL(inside ? file : path.join(WWW, 'index.html')).toString());
  });
  const win = new BrowserWindow({
    width: 1280, height: 800, backgroundColor: '#0b0d10', autoHideMenuBar: true,
    fullscreen: process.argv.includes('--tv'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs') },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadURL(`${ORIGIN}/index.html`);
});
app.on('window-all-closed', () => app.quit());
