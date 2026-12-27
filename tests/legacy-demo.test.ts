import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { localDb } from '../src/db/indexedDb';
import { DEMO_SOURCE_ID, removeDemoContent } from '../src/db/legacyDemo';

describe('removing the old demo content', () => {
  it('deletes what older builds seeded and keeps what the person added', async () => {
    const source = { type: 'm3u' as const, enabled: true, isDefault: false, profileIds: [], status: { state: 'idle' as const } };
    await localDb.saveSource({ ...source, id: DEMO_SOURCE_ID, name: 'Demo' });
    await localDb.saveSource({ ...source, id: 'mine', name: 'Mine' });
    const ch = { number: 1, name: 'c', streamUrl: 'https://x/a.m3u8', group: 'g' };
    await localDb.replaceSourceChannels(DEMO_SOURCE_ID, [{ ...ch, id: 'sample_ch_1', sourceId: DEMO_SOURCE_ID }]);
    await localDb.replaceSourceChannels('mine', [{ ...ch, id: 'mine_1', sourceId: 'mine' }]);
    const cam = { connectionType: 'hls' as const, favorite: false, order: 0, status: 'idle' as const };
    await localDb.saveCamera({ ...cam, id: 'sample_cam_1', name: 'demo', address: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8' });
    await localDb.saveCamera({ ...cam, id: 'sample_cam_2', name: 'repointed', address: 'http://192.168.0.9/video' });

    await removeDemoContent();

    expect((await localDb.getSources()).map((s) => s.id)).toEqual(['mine']);
    expect((await localDb.getChannels()).map((c) => c.id)).toEqual(['mine_1']);
    expect((await localDb.getCameras()).map((c) => c.id)).toEqual(['sample_cam_2']);
  });
});
