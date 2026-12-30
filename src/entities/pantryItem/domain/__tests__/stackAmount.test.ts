import { UNITS } from '#/test-utils/builders/measuringUnits';
import {
  insideOf,
  stackAmountIn,
  stackHeldIn,
  stackMeasure,
  type StackContents,
  type StackMeasure,
  wholeOneIn,
} from '../stackAmount';

const FLOUR: StackMeasure = { unitId: 'kg', packageSize: null, portions: null };
/** Cans of 400 g, each four portions. */
const CANS: StackMeasure = {
  unitId: 'can',
  packageSize: { quantity: 400, unitId: 'g' },
  portions: null,
};

describe('stackAmountIn', () => {
  it.each<[string, number, string, string, StackMeasure, number | null]>([
    ['grams in kilograms', 500, 'g', 'kg', FLOUR, 0.5],
    ['kilograms in grams', 1.25, 'kg', 'g', FLOUR, 1250],
    ['an amount in its own unit', 2, 'kg', 'kg', FLOUR, 2],
    ['a dozen in pieces', 2, 'doz', 'pc', FLOUR, 24],
    ['what a package holds in packages', 200, 'g', 'can', CANS, 0.5],
    ['its contents in another weight', 0.2, 'kg', 'can', CANS, 0.5],
    ['packages in what they hold', 3, 'can', 'g', CANS, 1200],
    ['a volume against a weight as unknown', 1, 'cup', 'g', FLOUR, null],
    ['a measure its packages do not state', 1, 'cup', 'can', CANS, null],
  ])('reads %s', (_case, quantity, unitId, to, stack, expected) => {
    expect(stackAmountIn({ quantity, unitId }, to, stack, UNITS)).toBe(
      expected,
    );
  });

  it('reads portions through the package they divide', () => {
    const cake: StackMeasure = {
      unitId: 'pc',
      packageSize: null,
      portions: { quantity: 8, unitId: 'can' },
    };

    expect(
      stackAmountIn({ quantity: 2, unitId: 'can' }, 'pc', cake, new Map()),
    ).toBe(0.25);
  });
});

describe('wholeOneIn', () => {
  const EGGS: StackMeasure = {
    unitId: 'pc',
    packageSize: { quantity: 50, unitId: 'g' },
    portions: null,
  };
  const CARTON: StackMeasure = {
    unitId: 'carton',
    packageSize: null,
    portions: { quantity: 18, unitId: 'pc' },
  };
  /** A head of garlic, ten cloves of it in 50 g. */
  const GARLIC: StackMeasure = {
    ...EGGS,
    portions: { quantity: 10, unitId: 'clove' },
  };

  it.each<[string, string | null, string, StackMeasure, number | null]>([
    ['an egg, in pieces', 'pc', 'pc', EGGS, 1],
    ['an egg, in dozens', 'pc', 'doz', EGGS, 1 / 12],
    ['an egg, in what it weighs', 'pc', 'g', EGGS, 50],
    ['an egg, in cartons of 18', 'pc', 'carton', CARTON, 1 / 18],
    ['a clove, in cloves', 'clove', 'clove', GARLIC, 1],
    ['no clove in a weight of the head', 'clove', 'g', GARLIC, null],
    ['no clove in weighed heads', 'clove', 'pc', GARLIC, null],
    ['nothing of a food that is split', null, 'pc', EGGS, null],
  ])('reads %s', (_case, wholeOnlyUnitId, unitId, stack, expected) => {
    const one = wholeOneIn(wholeOnlyUnitId, unitId, stack, UNITS);
    expect(one).toEqual(expected === null ? null : expect.closeTo(expected));
  });
});

describe('stackMeasure', () => {
  it.each<[string, number | null, StackMeasure['portions']]>([
    ['undivided', null, null],
    ['undivided for no portions', 0, null],
    ['by its portions', 4, { quantity: 4, unitId: 'slice' }],
  ])('measures a package %s', (_how, portions, expected) => {
    expect(
      stackMeasure({
        unitId: 'pc',
        size: { value: 400, unitId: 'g' },
        portions,
        portionUnitId: 'slice',
      }),
    ).toEqual({
      unitId: 'pc',
      packageSize: { quantity: 400, unitId: 'g' },
      portions: expected,
    });
  });
});

/** `value` in `unitId`, read alike in both systems. */
const reads = (value: number, unitId: string) => ({
  value,
  unitId,
  metric: { value, symbol: unitId, unitId },
  imperial: { value, symbol: unitId, unitId },
});

describe('stackHeldIn', () => {
  /** Two bags of 500 g, one of them half used, and a cake of 6 slices left. */
  const BAGS: StackContents = {
    heldQuantity: 1.5,
    unitId: 'pc',
    remaining: reads(750, 'g'),
    remainingPortions: null,
    portionUnitId: null,
  };
  const CAKE: StackContents = {
    heldQuantity: 0.75,
    unitId: 'pc',
    remaining: null,
    remainingPortions: 6,
    portionUnitId: 'can',
  };

  it.each<[string, StackContents, string, number | null]>([
    ['in its own unit', BAGS, 'pc', 1.5],
    ['by what its packages weigh', BAGS, 'kg', 0.75],
    ['by its portions', CAKE, 'can', 6],
    ['as unknown in a measure nothing on it states', BAGS, 'cup', null],
  ])('reads what a stack holds %s', (_how, stack, unitId, held) => {
    expect(stackHeldIn(stack, unitId, UNITS)).toBe(held);
  });
});

describe('insideOf', () => {
  it('states an amount by what is inside, for a stack that is shown so', () => {
    const jars = {
      heldQuantity: 1.5,
      unitId: 'pc',
      displayUnit: null,
      amountLeft: reads(750, 'g'),
    };

    expect(insideOf(0.5, jars)).toEqual(reads(250, 'g'));
    expect(insideOf(0.5, { ...jars, amountLeft: reads(1.5, 'pc') })).toBeNull();
  });
});
