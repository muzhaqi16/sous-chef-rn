import {
  CAN,
  CUP,
  DOZEN,
  GRAM,
  KILOGRAM,
  PIECE,
  TABLESPOON,
  UNITS,
} from '#/test-utils/builders/measuringUnits';
import { quantityIn, sumOf } from '#entities/unit/domain/conversion';

describe('an amount in another unit', () => {
  it.each([
    ['kilograms in grams', 1.5, KILOGRAM, GRAM, 1500],
    ['a dozen in pieces', 2, DOZEN, PIECE, 24],
    ['cans in cans', 3, CAN, CAN, 3],
  ])('reads %s', (_, quantity, from, to, expected) => {
    expect(quantityIn({ quantity, unitId: from.id }, to.id, UNITS)).toBe(
      expected,
    );
  });

  // The API states a can with a piece as its base, and that factor as no fact.
  it.each([
    ['a can against a piece', CAN, PIECE],
    ['a cup against a gram', CUP, GRAM],
  ])('answers none for %s', (_, from, to) => {
    expect(quantityIn({ quantity: 1, unitId: from.id }, to.id, UNITS)).toBe(
      null,
    );
  });

  it('answers none in a unit the device does not hold', () => {
    expect(
      quantityIn({ quantity: 1, unitId: 'unknown' }, GRAM.id, UNITS),
    ).toBeNull();
  });
});

describe('two amounts as one', () => {
  const cup = { quantity: 1, unitId: CUP.id };
  const spoons = { quantity: 4, unitId: TABLESPOON.id };

  it.each([
    ['the larger first', cup, spoons],
    ['the larger last', spoons, cup],
  ])('sums them in the larger unit, %s', (_, a, b) => {
    const sum = sumOf(a, b, UNITS);
    expect(sum?.unitId).toBe(CUP.id);
    expect(sum?.quantity).toBeCloseTo(1.25);
  });

  it('answers none where their units do not convert', () => {
    expect(sumOf(cup, { quantity: 1, unitId: GRAM.id }, UNITS)).toBeNull();
  });
});
