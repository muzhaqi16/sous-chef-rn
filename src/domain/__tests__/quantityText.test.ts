import { parseStoredQuantityText } from '../quantityText';

describe('parseStoredQuantityText', () => {
  it('reads API text, whose decimal is a period', () => {
    expect(parseStoredQuantityText('1.250')).toBe(1.25);
    expect(parseStoredQuantityText('1 1/4')).toBe(1.25);
    expect(parseStoredQuantityText(' 3 ')).toBe(3);
  });

  it('is null for text that is not a quantity', () => {
    expect(parseStoredQuantityText('')).toBeNull();
    expect(parseStoredQuantityText('abc')).toBeNull();
  });
});
