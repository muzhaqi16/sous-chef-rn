import {
  deductionLevelOf,
  type DeductionLevel,
} from '#entities/pantryItem/domain/deductionLevel';
import { toWholeOnes } from '#domain/wholeOnes';
import type { PantryActionSharedState } from '#features/pantry/types';
import { allHeld } from './judgeDeduction';

/**
 * Where taking `amount` of the sheet's unit leaves its slider; null while
 * nothing says how much of that unit is held. A food only counted whole is
 * taken by whole ones, or all of it as held.
 */
export function actionLevelOf(
  amount: number | null,
  shared: PantryActionSharedState,
): DeductionLevel | null {
  const all = allHeld(shared);
  if (all === null) return null;
  const level = deductionLevelOf(amount, {
    all,
    unit: shared.activeUnitInfo,
    isOwnUnit: shared.activeUnitId === shared.trackingUnitId,
    open: shared.openPackage,
    isPackaged: shared.isPackaged,
    isOneSize: shared.isOneSize,
  });
  const { wholeOne } = shared;
  if (!level || wholeOne === null) return level;
  const amountAt = (next: number) => {
    const taken = level.amountAt(next);
    return taken === all ? all : Math.min(all, toWholeOnes(taken, wholeOne));
  };
  return { ...level, amountAt };
}
