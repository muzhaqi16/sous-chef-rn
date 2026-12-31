import type { Unit } from '#domain/reference';
import {
  byId,
  CUP,
  GRAM,
  heldUnit,
  KILOGRAM,
  PIECE,
  TABLESPOON,
  TEASPOON,
} from '#/test-utils/builders/measuringUnits';
import { kitchenAmount } from '../kitchenAmount';

const spooned = (unit: Parameters<typeof heldUnit>[0], step: number) =>
  heldUnit(unit, { isDisplayedAsFraction: true, step });

const cup = spooned(CUP, 0.125);
const tbsp = spooned(TABLESPOON, 0.5);
const tsp = spooned(TEASPOON, 0.25);
const ml = heldUnit(
  { ...CUP, id: 'mL', isDisplayedAsFraction: false, conversionFactor: 1 },
  { isMetric: true },
);
const gram = heldUnit(GRAM, { isMetric: true });
const kilogram = heldUnit(KILOGRAM, { isMetric: true, step: 0.01 });
const piece = heldUnit(PIECE);

const HELD = byId([cup, tbsp, tsp, ml, gram, kilogram, piece]);

const measured = (quantity: number, unit: Unit, beside?: Unit) => {
  const shown = kitchenAmount({ quantity, unitId: unit.id }, HELD, beside?.id);
  return [Number(shown.quantity.toFixed(3)), shown.unitId];
};

describe('kitchenAmount', () => {
  it('keeps an amount its own unit has a mark for', () => {
    expect(measured(0.75, cup)).toEqual([0.75, 'cup']);
    expect(measured(2 / 3, cup)).toEqual([0.667, 'cup']);
    expect(measured(2, tbsp)).toEqual([2, 'tbsp']);
    expect(measured(0.25, kilogram)).toEqual([0.25, 'kg']);
  });

  it('reads an amount a little off a mark as that mark', () => {
    expect(measured(0.5045, cup)).toEqual([0.5, 'cup']);
    expect(measured(1.1, cup)).toEqual([1.125, 'cup']);
    expect(measured(0.1674, cup)).toEqual([2.5, 'tbsp']);
  });

  it('steps down to the largest unit that has a mark for it', () => {
    expect(measured(3 / 32, cup)).toEqual([1.5, 'tbsp']);
    expect(measured(5 / 12, cup)).toEqual([6.667, 'tbsp']);
    expect(measured(1 / 6, tbsp)).toEqual([0.5, 'tsp']);
    expect(measured(0.004, kilogram)).toEqual([4, 'g']);
  });

  it('takes the nearest mark where no unit has one for it', () => {
    expect(measured(1.15, tsp)).toEqual([1.25, 'tsp']);
    expect(measured(5 / 12, tsp)).toEqual([0.5, 'tsp']);
    expect(measured(1 / 8, tsp)).toEqual([0.125, 'tsp']);
    expect(measured(0.1, tsp)).toEqual([0.1, 'tsp']);
  });

  it('reads beside the food it stands in for, in a smaller unit alone', () => {
    expect(measured(1 / 8, cup, tbsp)).toEqual([2, 'tbsp']);
    expect(measured(1 / 8, cup, ml)).toEqual([30, 'mL']);
    // Half a teaspoon is no whole number of millilitres.
    expect(measured(0.5, tsp, ml)).toEqual([0.5, 'tsp']);
    expect(measured(2, tbsp, cup)).toEqual([2, 'tbsp']);
    expect(measured(1 / 8, cup, gram)).toEqual([0.125, 'cup']);
    // A tablespoon's worth or more is never counted in teaspoons.
    expect(measured(1 / 2, cup, tsp)).toEqual([0.5, 'cup']);
    expect(measured(0.5, tbsp, tsp)).toEqual([1.5, 'tsp']);
  });

  it('leaves a count, and an amount in a unit the device lacks, as stated', () => {
    expect(measured(0.3, piece)).toEqual([0.3, piece.id]);
    expect(kitchenAmount({ quantity: 0.094, unitId: 'unheld' }, HELD)).toEqual({
      quantity: 0.094,
      unitId: 'unheld',
    });
  });
});
