import 'fake-indexeddb/auto';
import { beforeAll, expect, it, vi } from 'vitest';
import { localDb } from '../db/indexedDb';
import { collectBackup, openBackup, restoreBackup, sealBackup } from './backup';

beforeAll(() => vi.stubGlobal('window', { crypto: globalThis.crypto }));

it('round-trips through an encrypted file', async () => {
  await localDb.saveSource({ id: 's1', name: 'Home', type: 'm3u', url: 'http://x.tv/get.php?password=secretpw' } as never);
  const file = await sealBackup(await collectBackup(), 'correct horse');
  expect(file).not.toContain('secretpw');
  await localDb.clearAllData();
  await restoreBackup(await openBackup(file, 'correct horse'));
  expect((await localDb.getSources())[0].name).toBe('Home');
});

it('rejects a wrong passphrase, a short one and a foreign file', async () => {
  const file = await sealBackup(await collectBackup(), 'correct horse');
  await expect(openBackup(file, 'wrong horse!')).rejects.toThrow(/Wrong passphrase/);
  await expect(openBackup('{"a":1}', 'correct horse')).rejects.toThrow(/not a TVMate backup/);
  await expect(sealBackup(await collectBackup(), 'short')).rejects.toThrow(/at least 8/);
});

it('keeps the parental PIN already on the device', async () => {
  const file = await sealBackup({ ...(await collectBackup()), settings: { lockedGroups: [], lockedChannelIds: [] } }, 'correct horse');
  await localDb.saveSettings({ parentalPinHash: 'mine', lockedGroups: ['Adult'], lockedChannelIds: [] } as never);
  await restoreBackup(await openBackup(file, 'correct horse'));
  expect(await localDb.getSettings()).toMatchObject({ parentalPinHash: 'mine', lockedGroups: ['Adult'] });
});
