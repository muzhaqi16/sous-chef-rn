import { heldReplica } from '#replica/heldReplica';
import { heldRow } from '#replica/useRow';
import { unitIndexIn } from '#entities/unit/unitData';
import { PANTRY_ITEM_TABLE } from './pantryRows.generated';
import { stackAmountIn } from './domain/stackAmount';
import { countFactorOver, inCountedUnit } from './domain/stockDisplay';
import { stackMeasureOf } from './stackMeasure';

/**
 * An amount entered in `unitId`, in the stack's own unit; an amount naming no
 * unit is in it already. Null when only the food could say how they compare.
 */
export function inTrackingUnit(
  pantryItemId: string,
  amount: number,
  unitId: string | null | undefined,
): number | null {
  const stack = heldRow(PANTRY_ITEM_TABLE, pantryItemId);
  if (!unitId || unitId === stack?.trackingUnit.id) return amount;
  if (!stack) return null;
  const units = unitIndexIn(heldReplica());
  const entered = units.get(unitId);
  const factor = entered && countFactorOver(entered, stack.trackingUnit.id);
  if (factor) return inCountedUnit(amount, factor);
  return stackAmountIn(
    { quantity: amount, unitId },
    stack.trackingUnit.id,
    stackMeasureOf(stack),
    units,
  );
}
