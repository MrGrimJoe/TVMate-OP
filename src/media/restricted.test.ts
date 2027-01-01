import { describe, expect, it } from 'vitest';
import { isAgeRestricted } from './restricted';

describe('age restriction', () => {
  it('catches provider flags, certificates and adult categories', () => {
    for (const item of [{ adult: true }, { rating: 'R' }, { rating: 'TV-MA' }, { category: 'Movies | Adults' }, { group: 'XXX VOD' }, { genre: 'Erotic' }, { title: 'Late Night 18+' }])
      expect(isAgeRestricted(item), JSON.stringify(item)).toBe(true);
  });
  it('leaves ordinary titles alone', () => {
    for (const item of [{ title: 'Adult Beginners' }, { rating: '8.1' }, { rating: 'PG-13' }, { title: '1918' }, { category: 'Young Adventure' }])
      expect(isAgeRestricted(item), JSON.stringify(item)).toBe(false);
  });
});
