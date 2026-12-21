import {
  byId,
  CAN,
  CUP,
  DOZEN,
  GRAM,
  heldUnit,
  KILOGRAM,
  PIECE,
} from '#/test-utils/builders/measuringUnits';
import type { UnitChangeRequest } from '../unitChange';
import { type MovedStack, unitChangeHere } from '../unitChangeHere';

const HELD = byId(
  [GRAM, KILOGRAM, CUP, PIECE, DOZEN, CAN].map(unit => heldUnit(unit)),
);

/** 1500 g of flour in one package, low under 500 g. */
const flour = (over: Partial<MovedStack> = {}): MovedStack => ({
  quantity: 1500,
  heldQuantity: 1500,
  minQuantity: 500,
  restockQuantity: null,
  measure: { unitId: 'g', packageSize: null, portions: null },
  batches: [{ id: 'b-1', quantity: 1500 }],
  heldIn: new Map(),
  ...over,
});

const moved = (stack: MovedStack, request: UnitChangeRequest) =>
  unitChangeHere(stack, request, HELD, () => null);

describe('unitChangeHere', () => {
  it('moves the amount, the minimum and the packages by the units’ factor', () => {
    expect(moved(flour(), { unitId: 'kg' })).toMatchObject({
      method: 'CONVERSION',
      isExact: true,
      quantityAfter: 1.5,
      heldQuantityAfter: 1.5,
      minQuantityAfter: 0.5,
      batches: [{ batchId: 'b-1', quantityAfter: 1.5 }],
      refusal: null,
    });
  });

  it('asks for the amount where only the food could say', () => {
    expect(moved(flour(), { unitId: 'cup' })).toMatchObject({
      method: null,
      quantityAfter: null,
      heldQuantityAfter: null,
      willDropThresholds: true,
    });
  });

  it('takes the amount the person states', () => {
    expect(
      moved(flour(), { unitId: 'cup', resolution: 'RECOUNT', quantity: 10 }),
    ).toMatchObject({ method: 'RECOUNT', quantityAfter: 10 });
  });

  it('shows pieces in dozens and keeps them counted in pieces', () => {
    const eggs = flour({
      quantity: 24,
      heldQuantity: 24,
      minQuantity: null,
      measure: { unitId: 'pc', packageSize: null, portions: null },
      batches: [],
    });

    expect(moved(eggs, { unitId: 'doz' })).toMatchObject({
      toUnit: { id: 'pc' },
      quantityAfter: 24,
      displayAmountAfter: { quantity: 2, unit: { id: 'doz' } },
    });
  });

  it('moves cans to what they hold, and forgets the can', () => {
    const beans = flour({
      quantity: 3,
      heldQuantity: 3,
      minQuantity: 1,
      measure: {
        unitId: 'can',
        packageSize: { quantity: 400, unitId: 'g' },
        portions: null,
      },
      batches: [],
    });

    expect(moved(beans, { unitId: 'g' })).toMatchObject({
      quantityAfter: 1200,
      minQuantityAfter: 400,
      willDropNetWeight: true,
    });
  });

  it('names the stack its item already has in the new unit', () => {
    const twice = flour({ heldIn: new Map([['kg', 'pi-2']]) });

    expect(moved(twice, { unitId: 'kg' })).toMatchObject({
      conflictingPantryItemId: 'pi-2',
    });
  });
});
