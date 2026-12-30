// Carries one sealed message from a phone to a TV and one reply back. It never holds the key,
// so it cannot read either. A session takes one offer and is wiped after ten minutes.
const TTL_MS = 10 * 60 * 1000;
const MAX_BYTES = 64 * 1024;
const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};
const reply = (status, body = null) => new Response(body, { status, headers: HEADERS });

export class PairSession {
  constructor(state) { this.state = state; }

  async fetch(request) {
    const kind = new URL(request.url).pathname.split('/').pop();
    const store = this.state.storage;
    if (request.method === 'PUT') {
      const body = await request.text();
      if (body.length > MAX_BYTES) return reply(413);
      // One offer and one answer per code, ever.
      if (await store.get(`used:${kind}`)) return reply(409);
      await store.put({ [kind]: body, [`used:${kind}`]: true });
      if (!(await store.getAlarm())) await store.setAlarm(Date.now() + TTL_MS);
      return reply(204);
    }
    if (request.method === 'GET') {
      const body = await store.get(kind);
      if (body === undefined) return reply(204);
      await store.delete(kind);
      return reply(200, body);
    }
    return reply(405);
  }

  async alarm() { await this.state.storage.deleteAll(); }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return reply(204);
    const match = new URL(request.url).pathname.match(/^\/pair\/([a-f0-9]{32})\/(offer|ack)$/);
    if (!match) return reply(404);
    return env.SESSIONS.get(env.SESSIONS.idFromName(match[1])).fetch(request);
  },
};
