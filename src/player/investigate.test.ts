import { describe, expect, it } from 'vitest';
import { investigateFailure } from './failureReason';

const answering = (status: number, type = 'video/mp4') =>
  (async () => new Response('', { status, headers: { 'content-type': type } })) as typeof fetch;

describe('investigating a failure with no stated cause', () => {
  const url = 'https://example.com/a.mp4';
  it('says what the server said', async () => {
    await expect(investigateFailure(url, answering(403))).resolves.toMatch(/refused access/);
    await expect(investigateFailure(url, answering(404))).resolves.toMatch(/no longer has/);
    await expect(investigateFailure(url, answering(200, 'text/html'))).resolves.toMatch(/web page/);
    await expect(investigateFailure(url, answering(200))).resolves.toMatch(/format/);
  });
  it('stays quiet when an answer cannot be read', async () => {
    const opaque = (async (_u: string, o: RequestInit) => { if (o.mode === 'cors') throw new TypeError(); return new Response(''); }) as unknown as typeof fetch;
    await expect(investigateFailure(url, opaque)).resolves.toBeUndefined();
  });
  it('reports a server that does not answer', async () => {
    const down = (async () => { throw new TypeError(); }) as unknown as typeof fetch;
    await expect(investigateFailure(url, down)).resolves.toMatch(/did not answer/);
  });
});
