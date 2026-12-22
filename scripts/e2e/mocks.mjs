// Test doubles for the end-to-end run: a pretend IP camera and a pretend Google (sign-in page and Drive API).
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';

const frames = [0, 1, 2, 3, 4, 5].map((i) => fs.readFileSync(new URL('./frames/f' + i + '.jpg', import.meta.url)));

/** A pretend IP Webcam on :8080 with CORS enabled, serving /video (MJPEG) and /shot.jpg. */
export function startCamera(port = 8080) {
  const server = http.createServer((req, res) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' };
    if (req.url?.startsWith('/shot.jpg')) {
      res.writeHead(200, { ...cors, 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
      return res.end(frames[Math.floor(Date.now() / 1000) % frames.length]);
    }
    if (req.url?.startsWith('/video')) {
      res.writeHead(200, { ...cors, 'Content-Type': 'multipart/x-mixed-replace; boundary=frame', 'Cache-Control': 'no-store' });
      let i = 0;
      const timer = setInterval(() => {
        const f = frames[i++ % frames.length];
        res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${f.length}\r\n\r\n`);
        res.write(f);
        res.write('\r\n');
      }, 200);
      req.on('close', () => clearInterval(timer));
      return;
    }
    res.writeHead(404, cors).end();
  });
  return new Promise((r) => server.listen(port, () => r(server)));
}

/** A pretend Google: OAuth page, Drive folders, resumable uploads. Records what it receives. */
export function startGoogle(appOrigin) {
  const state = { uploads: [], folders: [], inits: 0, revoked: 0, tokenSeen: new Set() };
  const sessions = new Map();
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
    'Access-Control-Expose-Headers': 'Location,Range',
  };
  const server = https.createServer(
    { key: fs.readFileSync(new URL('./certs/key.pem', import.meta.url)), cert: fs.readFileSync(new URL('./certs/cert.pem', import.meta.url)) },
    (req, res) => {
      const url = new URL(req.url, 'https://www.googleapis.com');
      const json = (code, body, extra = {}) => { res.writeHead(code, { ...cors, 'Content-Type': 'application/json', ...extra }); res.end(JSON.stringify(body)); };
      if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
      const auth = req.headers.authorization;
      if (auth) state.tokenSeen.add(auth);

      if (url.pathname === '/o/oauth2/v2/auth') {
        const st = url.searchParams.get('state');
        const back = `${url.searchParams.get('redirect_uri')}#access_token=ya29.mock&token_type=Bearer&expires_in=3599&scope=${encodeURIComponent(url.searchParams.get('scope'))}&state=${st}`;
        res.writeHead(302, { Location: back });
        return res.end();
      }
      if (url.pathname === '/revoke') { state.revoked++; return json(200, {}); }
      if (url.pathname === '/drive/v3/about') return json(200, { user: { emailAddress: 'demo@example.com' }, storageQuota: { usage: '4200000000', limit: '16106127360' } });
      if (url.pathname === '/drive/v3/files' && req.method === 'GET') return json(200, { files: [] });
      if (url.pathname === '/drive/v3/files' && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        return req.on('end', () => {
          const meta = JSON.parse(body);
          const id = `folder-${state.folders.length + 1}`;
          state.folders.push({ id, name: meta.name, parents: meta.parents });
          json(200, { id });
        });
      }
      if (url.pathname === '/upload/drive/v3/files' && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        return req.on('end', () => {
          state.inits++;
          const meta = JSON.parse(body);
          const id = `sess-${state.inits}`;
          sessions.set(id, { meta, length: Number(req.headers['x-upload-content-length']), type: req.headers['x-upload-content-type'] });
          res.writeHead(200, { ...cors, Location: `https://www.googleapis.com/upload/sessions/${id}` });
          res.end();
        });
      }
      if (url.pathname.startsWith('/upload/sessions/') && req.method === 'PUT') {
        const id = url.pathname.split('/').pop();
        const sess = sessions.get(id);
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        return req.on('end', () => {
          const buf = Buffer.concat(chunks);
          sess.data = Buffer.concat([sess.data ?? Buffer.alloc(0), buf]);
          if (sess.data.length >= sess.length) {
            state.uploads.push({ name: sess.meta.name, parents: sess.meta.parents, type: sess.type, bytes: sess.data.length, head: sess.data.subarray(0, 4).toString('hex') });
            json(200, { id: `file-${state.uploads.length}` });
          } else {
            res.writeHead(308, { ...cors, Range: `bytes=0-${sess.data.length - 1}` });
            res.end();
          }
        });
      }
      json(404, { error: { code: 404 } });
    }
  );
  return new Promise((r) => server.listen(8443, '127.0.0.1', () => r({ server, state })));
}
