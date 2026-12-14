import { templateSpan } from '../templateSpan';

describe('the days a template covers', () => {
  it('is its declared length when it has no meals', () => {
    expect(templateSpan(7, [])).toBe(7);
  });

  it('is its declared length when every meal falls inside it', () => {
    expect(templateSpan(7, [{ dayOffset: 0 }, { dayOffset: 6 }])).toBe(7);
  });

  it('reaches a meal past its declared length', () => {
    expect(templateSpan(7, [{ dayOffset: 2 }, { dayOffset: 9 }])).toBe(10);
  });
});
