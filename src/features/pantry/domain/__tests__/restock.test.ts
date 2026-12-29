import type { HeldUnit, StockAmount } from '#domain/stockAmount';
import { addedStock } from '../restock';

const bags = (count: number, over: { unitId?: string } = {}): StockAmount => ({
  packages: {
    count,
    size: { netWeight: 500, netWeightUnitId: 'g' },
    ...over,
  },
});

describe('addedStock', () => {
  const GRAMS: HeldUnit = { id: 'g', type: 'WEIGHT' };
  const PIECES: HeldUnit = { id: 'pc', type: 'COUNT' };
  /** A stack that reads grams, and an amount naming no unit as its own. */
  const inGrams = (quantity: number, unitId?: string | null) =>
    !unitId || unitId === 'g' ? quantity : null;

  it.each<[string, StockAmount, HeldUnit, number | null]>([
    [
      'an amount in the stack’s unit',
      { measured: { quantity: '1 1/2', unitId: 'g' } },
      GRAMS,
      1.5,
    ],
    [
      'unknown for an amount that does not convert',
      { measured: { quantity: 2, unitId: 'cup' } },
      GRAMS,
      null,
    ],
    [
      'unknown for an amount that reads as no number',
      { measured: { quantity: 'some' } },
      GRAMS,
      null,
    ],
    ['what the packages weigh in a weighed stack', bags(2), GRAMS, 1000],
    [
      'unknown for packages of no stated size in a weighed stack',
      { packages: { count: 2 } },
      GRAMS,
      null,
    ],
    ['the packages themselves in a counted stack', bags(2), PIECES, 2],
    [
      'the packages counted in the stack’s own unit',
      bags(2, { unitId: 'pc' }),
      PIECES,
      2,
    ],
    [
      'unknown for packages counted in another unit',
      bags(2, { unitId: 'can' }),
      PIECES,
      null,
    ],
  ])('is %s', (_what, amount, heldUnit, added) => {
    expect(addedStock(amount, heldUnit, inGrams)).toBe(added);
  });
});
