import {
  byId,
  CAN,
  CUP,
  DOZEN,
  GRAM,
  heldUnit,
  KILOGRAM,
  OUNCE,
  PIECE,
  POUND,
  TEASPOON,
} from '#/test-utils/builders/measuringUnits';
import { unitChoices } from '../unitChoices';

const grams = heldUnit(GRAM, { isMetric: true });
const kilograms = heldUnit(KILOGRAM, { isMetric: true });
const ounces = heldUnit(OUNCE);
const pounds = heldUnit(POUND);
const pieces = heldUnit(PIECE);
const item = heldUnit({ ...PIECE, id: 'item', baseUnitId: 'pc' });
const dozens = heldUnit(DOZEN);
const cups = heldUnit(CUP);
const teaspoons = heldUnit(TEASPOON);
const stones = heldUnit(
  { ...POUND, id: 'stone', conversionFactor: 6350.29318 },
  { isCommon: false },
);

const HELD = byId([
  grams,
  kilograms,
  ounces,
  pounds,
  stones,
  pieces,
  item,
  dozens,
  heldUnit(CAN),
  cups,
  teaspoons,
]);

const offered = (
  own: Parameters<typeof unitChoices>[0],
  system: Parameters<typeof unitChoices>[2] = 'METRIC',
) => unitChoices(own, HELD, system).map(unit => unit.id);

describe('unitChoices', () => {
  it('offers what a weight converts to, never a volume or a count', () => {
    expect(offered([kilograms])).toEqual(['kg', 'g']);
  });

  it('puts the units of its own system before those the reader uses', () => {
    expect(offered([kilograms], 'IMPERIAL')).toEqual(['kg', 'g', 'lb', 'oz']);
    expect(offered([pounds], 'METRIC')).toEqual(['lb', 'oz', 'kg', 'g']);
  });

  it('offers a kitchen spoon to a reader of either system', () => {
    expect(offered([cups], 'METRIC')).toEqual(['cup', 'tsp']);
  });

  it('offers one unit for each size of a count', () => {
    expect(offered([pieces])).toEqual(['pc', 'doz']);
  });

  it('keeps the order its own units come in', () => {
    expect(offered([grams, pieces])).toEqual(['g', 'pc', 'kg', 'doz']);
  });
});
