"""Runs the built app as the Android APK would see it, against fake providers that misbehave.

The bridge below copies the rules of MainActivity.kt (VLC user agent by default, 48 MB body limit,
base64 replies). It is a stand-in: it does not test Kotlin, libVLC or a real WebView.

    bun run build && python3 scripts/android-sim/run.py     (needs playwright and ffmpeg)
"""
import base64, json, pathlib, subprocess, tempfile, threading, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
DIST = ROOT / 'dist'
MAC = '00:1A:79:AB:CD:EF'
clip = pathlib.Path(tempfile.mkdtemp()) / 'clip.ts'
subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x180', '-t', '3',
                '-c:v', 'mpeg2video', str(clip)], check=True)
seen = {'vod_calls': 0, 'plays': []}


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def send(self, body, status=200, kind='application/json'):
        data = body if isinstance(body, bytes) else (body if isinstance(body, str) else json.dumps(body)).encode()
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        if url.path.startswith(('/live/', '/movie/', '/stream/')):
            return self.send(clip.read_bytes(), kind='video/mp2t')
        if url.path == '/get.php':                      # answers 200 with nothing in it
            return self.send('', kind='audio/x-mpegurl')
        if url.path == '/player_api.php':
            action = q.get('action')
            if not action:
                return self.send({'user_info': {'auth': 1, 'status': 'Active'}})
            if action == 'get_live_streams':
                return self.send([{'stream_id': 7, 'name': 'Fake News'}])
            if action == 'get_vod_streams':             # busy the first time it is asked
                seen['vod_calls'] += 1
                if seen['vod_calls'] == 1:
                    return self.send('busy', 503)
                return self.send([{'stream_id': 8, 'name': 'Fake Film', 'container_extension': 'ts'}])
            return self.send([])
        if url.path == '/portal.php':                   # insists on the box's cookie and agent
            if 'mac=' not in self.headers.get('Cookie', '') or 'MAG' not in self.headers.get('User-Agent', ''):
                return self.send('Authorization failed.', kind='text/plain')
            key = f"{q.get('type')}/{q.get('action')}"
            here = f"http://127.0.0.1:{self.server.server_port}"
            js = {
                'stb/handshake': {'token': 'T'},
                'itv/get_all_channels': {'data': [{'id': 1, 'name': 'Box One', 'cmd': 'ffrt http://localhost/ch/1'}]},
                'vod/get_ordered_list': {'total_items': 3, 'max_page_items': 1, 'data': [
                    {'id': q.get('p'), 'name': f"Box Film {q.get('p')}", 'cmd': f"blob{q.get('p')}=="}]},
                'itv/create_link': {'cmd': f'ffmpeg {here}/stream/box.ts'},
                'vod/create_link': {'cmd': f'ffmpeg {here}/stream/film.ts'},
            }.get(key, {})
            return self.send('<br />\n<b>Warning</b>: fake PHP notice<br />\n' + json.dumps({'js': js}), kind='text/html')
        self.send('not found', 404, 'text/plain')


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a): return None


def native(_source, raw):
    """One bridge message in, one reply out, as MainActivity.handle does."""
    msg = json.loads(raw)
    reply = {'id': msg.get('id'), 'ok': True, 'data': {}}
    if msg['type'] == 'hello':
        reply['data'] = {'isTv': False}
    elif msg['type'] == 'play':
        seen['plays'].append(msg['url'])
    elif msg['type'] == 'fetch':
        headers = {'User-Agent': 'VLC/3.0.20 LibVLC/3.0.20', **msg['headers']}
        request = urllib.request.Request(msg['url'], headers=headers, method=msg['method'])
        try:
            try:
                res = urllib.request.build_opener(NoRedirect).open(request, timeout=20)
            except urllib.error.HTTPError as e:
                res = e
            body = res.read(msg.get('limit') or -1)
            assert len(body) <= 48 * 1024 * 1024, 'Response too large'
            reply['data'] = {'status': res.status, 'url': msg['url'], 'body': base64.b64encode(body).decode(),
                             'headers': {k.lower(): v for k, v in res.headers.items()
                                         if k.lower() not in ('content-encoding', 'content-length', 'set-cookie')}}
        except Exception as e:
            reply = {'id': msg.get('id'), 'ok': False, 'error': f'Network request failed ({type(e).__name__})'}
    return json.dumps(reply)


BRIDGE = """window.tvmateNative = { onmessage: null, postMessage(m) {
  window.__native(m).then(r => window.tvmateNative.onmessage({ data: r })); } };"""
MIME = {'.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json',
        '.webmanifest': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png'}


def asset(route):
    path = DIST / (urlparse(route.request.url).path.lstrip('/') or 'index.html')
    path = path if path.is_file() else DIST / 'index.html'
    route.fulfill(body=path.read_bytes(), content_type=MIME.get(path.suffix, 'application/octet-stream'))


STORE = """([name, rows]) => new Promise(ok => { const q = indexedDB.open('tvmate_op_db'); q.onsuccess = () => {
  const t = q.result.transaction(name, 'readwrite'); rows.forEach(r => t.objectStore(name).put(r));
  t.oncomplete = () => ok(); }; })"""
READ = """name => new Promise(ok => { const q = indexedDB.open('tvmate_op_db'); q.onsuccess = () => {
  const r = q.result.transaction(name).objectStore(name).getAll(); r.onsuccess = () => ok(r.result); }; })"""


def main():
    server = ThreadingHTTPServer(('127.0.0.1', 0), Provider)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    here = f'http://127.0.0.1:{server.server_port}'
    results = []

    def check(name, ok, detail=''):
        results.append(ok)
        print('PASS' if ok else 'FAIL', name, detail)

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True,
                                   service_workers='block').new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.expose_binding('__native', native)
        page.add_init_script(BRIDGE)
        app = 'https://appassets.androidplatform.net'
        page.route(app + '/**', asset)
        page.goto(app + '/index.html')
        page.wait_for_load_state('networkidle')
        base = {'enabled': True, 'profileIds': [], 'status': {'state': 'idle', 'message': ''}}
        page.evaluate(STORE, ['sources', [
            {**base, 'id': 'list', 'name': 'List', 'type': 'm3u', 'url': f'{here}/get.php?username=u&password=p&output=ts'},
            {**base, 'id': 'box', 'name': 'Box', 'type': 'stalker', 'url': here, 'macAddress': MAC},
        ]])
        page.reload()
        for _ in range(60):                             # the automatic refresh starts after 5 s
            page.wait_for_timeout(500)
            sources = page.evaluate(READ, 'sources')
            if all(s.get('lastSyncedAt') for s in sources):
                break
        counts = {s['id']: s.get('itemCounts') or {} for s in sources}
        check('empty get.php falls back to the Xtream API', counts['list'].get('live') == 1, counts['list'])
        check('a busy movie request is asked again', counts['list'].get('vod') == 1, counts['list'])
        check('Stalker loads with cookie and agent, every movie page',
              counts['box'].get('live') == 1 and counts['box'].get('vod') == 3, counts['box'])

        page.goto(app + '/index.html?section=live')
        page.wait_for_timeout(1500)
        for name in ('Fake News', 'Box One'):
            before = len(seen['plays'])
            row = page.get_by_text(name, exact=True).last
            row.click(); page.wait_for_timeout(600)
            if len(seen['plays']) == before:            # a second tap opens full screen
                row.click(); page.wait_for_timeout(1200)
            got = seen['plays'][-1] if len(seen['plays']) > before else ''
            ok = bool(got) and subprocess.run(['ffprobe', '-v', 'error', got], capture_output=True).returncode == 0
            check(f'{name}: the native player is given a stream that opens', ok, got)
        check('no page errors', not errors, errors[:2])
        browser.close()
    server.shutdown()
    print(f'\n{sum(results)}/{len(results)} passed')
    raise SystemExit(0 if all(results) else 1)


main()
