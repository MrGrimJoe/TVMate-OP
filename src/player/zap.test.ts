import { expect, it } from 'vitest';
import { zapKey } from './zap';

it('maps channel keys, digits and last channel', () => {
  expect(zapKey({ key: 'PageUp' }, false, false)).toEqual({ kind: 'step', by: 1 });
  expect(zapKey({ key: '', keyCode: 428 }, true, false)).toEqual({ kind: 'step', by: -1 });
  expect(zapKey({ key: '7' }, false, false)).toEqual({ kind: 'digit', digit: '7' });
  expect(zapKey({ key: 'Backspace' }, false, false)).toEqual({ kind: 'last' });
});

it('leaves Up/Down as volume on the web and as navigation inside TV controls', () => {
  expect(zapKey({ key: 'ArrowUp' }, false, false)).toBeNull();
  expect(zapKey({ key: 'ArrowUp' }, true, true)).toBeNull();
  expect(zapKey({ key: 'ArrowDown' }, true, false)).toEqual({ kind: 'step', by: -1 });
});
