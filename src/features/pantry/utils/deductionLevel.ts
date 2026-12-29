import {
  deductionLevelOf,
  type DeductionLevel,
} from '#entities/pantryItem/domain/deductionLevel';
import type { PantryActionSharedState } from '#features/pantry/types';
import { allHeld } from './judgeDeduction';

/**
 * Where taking `amount` of the sheet's unit leaves its slider; null while
 * nothing says how much of that unit is held.
 */
export function actionLevelOf(
  amount: number | null,
  shared: PantryActionSharedState,
): DeductionLevel | null {
  const all = allHeld(shared);
  return all === null
    ? null
    : deductionLevelOf(amount, {
        all,
        unit: shared.activeUnitInfo,
        isOwnUnit: shared.activeUnitId === shared.trackingUnitId,
        open: shared.openPackage,
        isPackaged: shared.isPackaged,
        isOneSize: shared.isSizeKnown,
      });
}
