import { expect, it } from 'vitest';
import { applyGuideOffsets } from './guideOffset';

it('shifts only the source that has a correction', () => {
  const p = (sourceId: string) => ({ id: sourceId, sourceId, channelEpgId: 'c', title: 't', start: 0, end: 1000 });
  const out = applyGuideOffsets([p('a'), p('b')], [{ id: 'a', config: { epgTimeOffsetHours: -2 } } as never, { id: 'b' } as never]);
  expect(out.map((x) => x.start)).toEqual([-7_200_000, 0]);
});
