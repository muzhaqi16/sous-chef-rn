import { buyableAmount } from '#features/mealPlan/domain/buyableAmount';
import type { MeasuringUnit } from '#entities/unit/domain/conversion';
import {
  CAN,
  CUP,
  GRAM,
  KILOGRAM,
  OUNCE,
  POUND,
  TEASPOON,
} from '#/test-utils/builders/measuringUnits';

describe('the amount a shop sells', () => {
  it.each<[string, number, MeasuringUnit, number]>([
    ['part of a can as a whole one', 0.4, CAN, 1],
    ['a can and a bit as two', 1.1, CAN, 2],
    ['a whole count as it is', 3, CAN, 3],
    ['grams to the next 5', 62, GRAM, 65],
    ['hundreds of grams to the next 50', 310, GRAM, 350],
    ['a thousand grams and over to the next 100', 1130, GRAM, 1200],
    ['ounces to the next whole', 4.3, OUNCE, 5],
    ['cups to the next quarter', 1.1, CUP, 1.25],
    ['pounds to the next quarter', 0.6, POUND, 0.75],
    ['kilograms to the next quarter', 1.2, KILOGRAM, 1.25],
  ])('rounds %s', (_, needed, unit, sold) => {
    expect(buyableAmount(needed, unit)).toBe(sold);
  });

  it.each<[string, number, MeasuringUnit]>([
    ['a quarter teaspoon', 0.25, TEASPOON],
    ['twelve teaspoons, which are four tablespoons', 12, TEASPOON],
    ['15 grams', 15, GRAM],
  ])('states no amount for %s', (_, needed, unit) => {
    expect(buyableAmount(needed, unit)).toBeNull();
  });

  it('reads an amount in a unit the device does not hold as a count', () => {
    expect(buyableAmount(0.4, null)).toBe(1);
  });

  it('adds nothing to an amount float arithmetic left just past a step', () => {
    expect(buyableAmount(0.1 + 0.2 + 2.7, CAN)).toBe(3);
  });

  it('is never less than what is needed', () => {
    const needs = Array.from({ length: 400 }, (_, i) => (i + 1) * 3.37);
    for (const unit of [CAN, CUP, GRAM, KILOGRAM, OUNCE, POUND]) {
      for (const needed of needs) {
        expect(buyableAmount(needed, unit) ?? needed).toBeGreaterThanOrEqual(
          needed,
        );
      }
    }
  });
});
