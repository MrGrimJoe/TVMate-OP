import { describe, expect, it } from 'vitest';
import worker, { PairSession } from '../../relay/worker.js';
import { newPairCode, offerFor, open, partCollector, toParts, pairText, parsePairText, seal } from './pair';
import { openDeviceSecret, sealForDevice } from '../security/deviceSecret';

const memory = () => {
  const m = new Map<string, unknown>();
  let alarm: number | null = null;
  return {
    storage: {
      get: async (k: string) => m.get(k),
      put: async (o: Record<string, unknown>) => { Object.entries(o).forEach(([k, v]) => m.set(k, v)); },
      delete: async (k: string) => m.delete(k),
      deleteAll: async () => m.clear(),
      getAlarm: async () => alarm,
      setAlarm: async (t: number) => { alarm = t; },
    },
  };
};

describe('phone login', () => {
  it('reads its own code and nothing else', () => {
    const code = newPairCode();
    expect(parsePairText(pairText(code))).toEqual(code);
    expect(parsePairText('http://example.com/list.m3u')).toBeNull();
  });

  it('can only be opened with the same code and as the same kind', async () => {
    const code = newPairCode();
    const sealed = await seal(code, 'offer', { secret: 'pw' });
    expect(sealed).not.toContain('pw"');
    await expect(open(code, 'offer', sealed)).resolves.toEqual({ secret: 'pw' });
    await expect(open(newPairCode(), 'offer', sealed)).rejects.toThrow();
    await expect(open(code, 'ack', sealed)).rejects.toThrow();
  });

  it('leaves phone-only fields behind', () => {
    const offer = offerFor(
      { id: 's', name: 'P', type: 'stalker', enabled: true, isDefault: true, profileIds: ['a'], secretRefId: 'x', stalkerGeneratedIds: true, status: { state: 'connected' } },
      'pw',
      []
    );
    expect(offer.source.secretRefId).toBeUndefined();
    expect(offer.source.isDefault).toBe(false);
    expect(offer.source.stalkerGeneratedIds).toBe(true);
  });

  it('splits long messages to fit ntfy and puts them back together', () => {
    const long = 'x'.repeat(9000);
    const parts = toParts(long);
    expect(parts).toHaveLength(3);
    expect(parts.every((p) => p.length < 4096)).toBe(true);
    const collect = partCollector();
    expect([parts[2], parts[0], parts[0]].map(collect)).toEqual([null, null, null]);
    expect(collect(parts[1])).toBe(long);
  });

  it('keeps a password on the device', async () => {
    await expect(openDeviceSecret(await sealForDevice('pw'))).resolves.toBe('pw');
  });

  it('relay hands a message over once and takes only one', async () => {
    const session = new PairSession(memory() as never);
    const env = { SESSIONS: { idFromName: (s: string) => s, get: () => session } };
    const url = `https://r.example/pair/${'a'.repeat(32)}/offer`;
    const call = (method: string, body?: string) => worker.fetch(new Request(url, { method, body }), env as never);
    expect((await call('GET')).status).toBe(204);
    expect((await call('PUT', 'sealed')).status).toBe(204);
    expect((await call('PUT', 'other')).status).toBe(409);
    expect(await (await call('GET')).text()).toBe('sealed');
    expect((await call('GET')).status).toBe(204);
    expect((await call('PUT', 'again')).status).toBe(409);
  });
});
