import {
  CAN,
  DOZEN,
  GRAM,
  heldUnit,
  PIECE,
} from '#/test-utils/builders/measuringUnits';
import { piecesHeld } from '../piecesHeld';

const UNITS = new Map(
  [CAN, DOZEN, GRAM, PIECE].map(unit => [unit.id, heldUnit(unit)]),
);

describe('what a pack holds, in the unit packs are counted in', () => {
  it.each([
    ['pieces, when packs are counted in pieces', 4, PIECE, PIECE.id, 4],
    ['pieces, when packs name no unit', 4, PIECE, null, 4],
    ['a dozen as twelve pieces', 1, DOZEN, null, 12],
    ['cans, when packs are counted in cans', 6, CAN, CAN.id, 6],
  ])('reads %s', (_, amount, unit, countedIn, quantity) => {
    expect(piecesHeld({ amount, unitId: unit.id }, countedIn, UNITS)).toEqual({
      quantity,
      unitId: countedIn ?? PIECE.id,
    });
  });

  // A piece of 10 cans is a pack of its own, and one of 500 g is sized by it.
  it.each([
    ['cans in a piece', CAN, PIECE.id],
    ['pieces in a can', PIECE, CAN.id],
    ['grams in a piece', GRAM, null],
  ])('answers none for %s', (_, unit, countedIn) => {
    expect(
      piecesHeld({ amount: 10, unitId: unit.id }, countedIn, UNITS),
    ).toBeNull();
  });

  it('answers none for packs of no unit while the device holds no piece', () => {
    expect(
      piecesHeld({ amount: 4, unitId: PIECE.id }, null, new Map()),
    ).toBeNull();
  });
});
