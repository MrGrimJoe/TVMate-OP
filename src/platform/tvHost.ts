/** Bridge for packaged Samsung (Tizen) and LG (webOS) apps: playback uses the TV's own player. */
const w = window as any;

export function installTvHost(): void {
  const tizen = w.webapis?.avplay;
  const webos = w.webOS || w.PalmSystem;
  if (w.tvmateNative || (!tizen && !webos)) return;
  const bridge = {
    onmessage: null as null | ((e: { data: string }) => void),
    postMessage(raw: string) {
      const msg = JSON.parse(raw);
      const reply = (ok: boolean, data?: object, error?: string) =>
        setTimeout(() => bridge.onmessage?.({ data: JSON.stringify({ id: msg.id, ok, data, error }) }));
      if (msg.type === 'hello') reply(true, { isTv: true, fetch: false });
      else if (msg.type === 'exit') exit();
      else if (msg.type === 'play') play(msg, (error) => reply(!error, {}, error));
    },
  };
  w.tvmateNative = bridge;

  // Samsung only sends number and channel keys to apps that ask for them.
  for (const key of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'ChannelUp', 'ChannelDown', 'PreviousChannel']) {
    try { w.tizen?.tvinputdevice.registerKey(key); } catch { /* not on this model */ }
  }

  function exit() {
    if (w.tizen) w.tizen.application.getCurrentApplication().exit();
    else window.close();
  }

  function play(msg: { url: string }, done: (error?: string) => void) {
    const [url, suffix = ''] = msg.url.split('|');
    const surface = document.createElement(tizen ? 'object' : 'video') as any;
    surface.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:cover;background:#000;z-index:999';
    if (tizen) surface.type = 'application/avplayer';
    document.body.appendChild(surface);
    document.documentElement.dataset.tvPlaying = 'true';
    let finished = false;
    const finish = (error?: string) => {
      if (finished) return;
      finished = true;
      window.removeEventListener('keydown', onKey, true);
      delete document.documentElement.dataset.tvPlaying;
      if (tizen) {
        try { tizen.stop(); tizen.close(); } catch { /* already closed */ }
      } else {
        surface.removeAttribute('src');
        surface.load();
      }
      surface.remove();
      done(error);
    };
    const fail = () => finish('This stream could not be played.');
    const onKey = (e: KeyboardEvent) => {
      // 10009 = Samsung Back, 461 = LG Back, 413 = Stop.
      if ([10009, 461, 413, 27].includes(e.keyCode)) finish();
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    try {
      if (tizen) {
        tizen.open(url);
        const agent = new URLSearchParams(suffix).get('User-Agent');
        if (agent) tizen.setStreamingProperty('USER_AGENT', agent);
        tizen.setDisplayRect(0, 0, 1920, 1080);
        tizen.setListener({ onerror: fail, onstreamcompleted: () => finish() });
        tizen.prepareAsync(() => tizen.play(), fail);
      } else {
        surface.onerror = fail;
        surface.onended = () => finish();
        surface.autoplay = true;
        surface.src = url;
      }
    } catch {
      fail();
    }
  }
}
