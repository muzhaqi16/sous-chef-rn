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

/** One of its purchases: what it holds, in packages of its own size. */
type MovedPurchase = Pick<PantryItemBatch, 'id' | 'quantity'> & {
  readonly held: number;
  readonly measure: StackMeasure;
};

/** The stack a unit change moves, as the device holds it. */
export type MovedStack = Pick<
  PantryItem,
  'quantity' | 'heldQuantity' | 'minQuantity' | 'restockQuantity'
> & {
  /** What one package holds by the stack's default. */
  readonly measure: StackMeasure;
  readonly batches: readonly MovedPurchase[];
  /** The units its food is already held in, by another stack. */
  readonly heldIn: ReadonlyMap<string, string>;
};

/**
 * What moving `stack` as `request` would do, worked out by the units' factors
 * and by what each purchase says its packages hold. Units nothing joins have no
 * route, so the person is asked how much there is. Null where the device holds
 * neither unit. `fractionOf` writes the fraction an amount in dozens reads with.
 */
export function unitChangeHere(
  stack: MovedStack,
  request: UnitChangeRequest,
  units: ReadonlyMap<string, Unit>,
  fractionOf: (quantity: number) => string | null,
): UnitChangePreview | null {
  const { measure } = stack;
  const fromUnit = units.get(measure.unitId);
  const asked = units.get(request.unitId);
  if (!fromUnit || !asked) return null;
  // A dozen of the pieces it counts changes only how the stack reads.
  const dozen = countFactorOver(asked, fromUnit.id);
  const toUnit = dozen === null ? asked : fromUnit;
  const moves = toUnit.id !== fromUnit.id;
  const factorOf = (one: StackMeasure) =>
    stackAmountIn({ quantity: 1, unitId: fromUnit.id }, toUnit.id, one, units);
  const factor = factorOf(measure);
  const converted = (value: number) =>
    factor === null ? null : snapStock(value * factor);
  const threshold = (value: number | null) =>
    value === null ? null : converted(value);

  const recounted =
    request.resolution === 'RECOUNT' && request.quantity !== undefined
      ? inCountedUnit(request.quantity, dozen ?? 1)
      : null;
  const held = stack.heldQuantity;
  // Each purchase by its own size; a recount is shared out by what each held.
  const batches = stack.batches.flatMap(batch => {
    const each =
      recounted === null
        ? factorOf(batch.measure) ?? factor
        : held > 0
        ? recounted / held
        : null;
    return each === null
      ? []
      : [
          {
            batchId: batch.id,
            quantityBefore: batch.quantity,
            quantityAfter: snapStock(
              (moves ? batch.held : batch.quantity) * each,
            ),
          },
        ];
  });
  const sum = (amounts: readonly number[]) =>
    snapStock(amounts.reduce((total, amount) => total + amount, 0));
  const areAllHeld =
    moves &&
    batches.length > 0 &&
    sum(stack.batches.map(batch => batch.held)) === snapStock(held);
  const heldAfter =
    recounted ??
    (areAllHeld
      ? sum(batches.map(({ quantityAfter }) => quantityAfter))
      : converted(held));
  const shown =
    heldAfter === null
      ? null
      : shownStock(heldAfter, toUnit, dozen === null ? null : asked);
  return {
    method:
      recounted !== null ? 'RECOUNT' : factor === null ? null : 'CONVERSION',
    isExact: recounted === null && factor !== null ? true : null,
    willIgnoreQuantity: held === 0,
    fromUnit,
    toUnit,
    quantityBefore: stack.quantity,
    quantityAfter: moves ? heldAfter : recounted ?? converted(stack.quantity),
    heldQuantityAfter: heldAfter,
    batches,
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
      fraction: shown.unit.id === toUnit.id ? null : fractionOf(shown.quantity),
    },
    refusal: null,
  };
}
