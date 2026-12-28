import type {
  PantryActionSharedState,
  UsedBatch,
} from '#features/pantry/types';

/** Packages held, a started one as its part, where a quantity counts it whole. */
interface HeldPackages {
  batch: number;
  stack: number;
}

/**
 * The stock a use or a waste from one batch reads: what that batch holds, so
 * its cap, what is left and "use all" are the batch's. A converted unit's
 * figure moves in proportion, as conversions are linear.
 */
export const scopedToBatch = (
  shared: PantryActionSharedState,
  batch: UsedBatch,
  held: HeldPackages,
): PantryActionSharedState => {
  const share =
    batch.remainingNetWeight !== null && shared.remainingNetWeight
      ? batch.remainingNetWeight / shared.remainingNetWeight
      : held.stack > 0
      ? held.batch / held.stack
      : 1;
  const available =
    shared.activeUnitId === shared.trackingUnitId
      ? held.batch
      : (shared.availableInSelectedUnit ?? 0) * share;
  return {
    ...shared,
    trackingQuantity: batch.quantity,
    availableInSelectedUnit:
      shared.availableInSelectedUnit === null ? null : available,
    leftAfter: drawn => shared.leftAfter(drawn + held.stack - held.batch),
    remainingNetWeight: batch.remainingNetWeight ?? shared.remainingNetWeight,
  };
};
