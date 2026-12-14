import { countFactorOver, inCountedUnit } from './domain/stockDisplay';
import { heldReplica } from '#replica/heldReplica';
import { heldRow } from '#replica/useRow';
import { unitIndexIn } from '#entities/unit/unitData';
import { PANTRY_ITEM_TABLE } from './pantryRows.generated';

/**
 * An amount entered in `unitId`, in the stack's tracking unit when no
 * conversion is needed: the tracking unit itself, or a dozen of it. Null when
 * only the server can convert it.
 */
export function inTrackingUnit(
  pantryItemId: string,
  amount: number,
  unitId: string | null | undefined,
): number | null {
  const trackingUnitId = heldRow(PANTRY_ITEM_TABLE, pantryItemId)?.trackingUnit
    .id;
  if (!unitId || unitId === trackingUnitId) return amount;
  const entered = unitIndexIn(heldReplica()).get(unitId);
  const factor = entered ? countFactorOver(entered, trackingUnitId) : null;
  return factor === null ? null : inCountedUnit(amount, factor);
}
