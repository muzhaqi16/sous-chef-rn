import type { MeasuringUnit } from '#entities/unit/domain/conversion';
import { CAN, GRAM, POUND } from '#/test-utils/builders/measuringUnits';
import { amountToRestock } from '../amountToRestock';

type Levels = Partial<Parameters<typeof amountToRestock>[0]>;

describe('what to buy of a stack', () => {
  it.each<[string, Levels, MeasuringUnit | null, number | null]>([
    ['up to its restock level', { restockQuantity: 5 }, CAN, 3],
    ['up to twice its low mark', { minQuantity: 3 }, CAN, 4],
    [
      'up to its restock level before its low mark',
      { minQuantity: 3, restockQuantity: 4 },
      CAN,
      2,
    ],
    ['one with no level set', {}, CAN, 1],
    ['one at its level or over it', { restockQuantity: 2 }, CAN, 1],
    [
      'whole cans, for one open',
      { restockQuantity: 5, heldQuantity: 2.5 },
      CAN,
      3,
    ],
    [
      'a weight as a shop sells it',
      { restockQuantity: 2.5, heldQuantity: 1.1 },
      POUND,
      1.5,
    ],
    ['no amount of a few grams', {}, GRAM, null],
    ['one of a unit the device lacks', {}, null, 1],
  ])('is %s', (_, levels, unit, bought) => {
    const stack = {
      heldQuantity: 2,
      minQuantity: null,
      restockQuantity: null,
      ...levels,
    };
    expect(amountToRestock(stack, unit)).toBe(bought);
  });
});
