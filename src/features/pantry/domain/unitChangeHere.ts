import type { Unit } from '#domain/reference';
import type {
  PantryItem,
  PantryItemBatch,
} from '#entities/pantryItem/domain/pantryItem';
import {
  type StackMeasure,
  stackAmountIn,
} from '#entities/pantryItem/domain/stackAmount';
import {
  countFactorOver,
  inCountedUnit,
  shownStock,
  snapStock,
} from '#entities/pantryItem/domain/stockDisplay';
import type { UnitChangePreview, UnitChangeRequest } from './unitChange';

/** The stack a unit change moves, as the device holds it. */
export type MovedStack = Pick<
  PantryItem,
  'quantity' | 'heldQuantity' | 'minQuantity' | 'restockQuantity'
> & {
  readonly measure: StackMeasure;
  readonly batches: readonly Pick<PantryItemBatch, 'id' | 'quantity'>[];
  /** The units its food is already held in, by another stack. */
  readonly heldIn: ReadonlyMap<string, string>;
};

/**
 * What moving `stack` as `request` would do, worked out by the units' factors
 * and by what the stack says a package holds. Units nothing joins have no
 * route, so the person is asked how much there is. Null where the device holds
 * neither unit. `fractionOf` writes the fraction an amount reads with, if any.
 */
export function unitChangeHere(
  stack: MovedStack,
  request: UnitChangeRequest,
  units: ReadonlyMap<string, Unit>,
  fractionOf: (quantity: number, unit: Unit) => string | null,
): UnitChangePreview | null {
  const { measure } = stack;
  const fromUnit = units.get(measure.unitId);
  const asked = units.get(request.unitId);
  if (!fromUnit || !asked) return null;
  // A dozen of the pieces it counts changes only how the stack reads.
  const dozen = countFactorOver(asked, fromUnit.id);
  const toUnit = dozen === null ? asked : fromUnit;
  const moves = toUnit.id !== fromUnit.id;
  const factor = stackAmountIn(
    { quantity: 1, unitId: fromUnit.id },
    toUnit.id,
    measure,
    units,
  );
  const converted = (value: number) =>
    factor === null ? null : snapStock(value * factor);
  const threshold = (value: number | null) =>
    value === null ? null : converted(value);

  const recounted =
    request.resolution === 'RECOUNT' && request.quantity !== undefined
      ? inCountedUnit(request.quantity, dozen ?? 1)
      : null;
  const heldAfter = recounted ?? converted(stack.heldQuantity);
  const shown =
    heldAfter === null
      ? null
      : shownStock(heldAfter, toUnit, dozen === null ? null : asked);
  return {
    method:
      recounted !== null ? 'RECOUNT' : factor === null ? null : 'CONVERSION',
    isExact: recounted === null && factor !== null ? true : null,
    willIgnoreQuantity: stack.heldQuantity === 0,
    fromUnit,
    toUnit,
    quantityBefore: stack.quantity,
    quantityAfter: recounted ?? converted(stack.quantity),
    heldQuantityAfter: heldAfter,
    batches: stack.batches.flatMap(({ id, quantity }) => {
      const quantityAfter = converted(quantity);
      return quantityAfter === null
        ? []
        : [{ batchId: id, quantityBefore: quantity, quantityAfter }];
    }),
    minQuantityAfter: threshold(stack.minQuantity),
    restockQuantityAfter: threshold(stack.restockQuantity),
    willDropNetWeight: moves && measure.packageSize !== null,
    willDropPortions: moves && measure.portions !== null,
    willDropThresholds:
      factor === null &&
      (stack.minQuantity !== null || stack.restockQuantity !== null),
    conflictingPantryItemId: moves ? stack.heldIn.get(toUnit.id) ?? null : null,
    displayAmountAfter: shown && {
      quantity: shown.quantity,
      unit: shown.unit,
      fraction: fractionOf(shown.quantity, shown.unit),
    },
    refusal: null,
  };
}
