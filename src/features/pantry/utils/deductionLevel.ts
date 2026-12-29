import {
  openPackageOf,
  packageReached,
  type OpenPackage,
  type TakenIn,
} from '#entities/pantryItem/domain/openPackage';
import { packagesStarted } from '#entities/pantryItem/domain/stockDisplay';
import { EMPTY_LEVEL, FULL_LEVEL } from '#domain/partLevels';
import { isSameQuantity } from '#domain/quantityText';
import type { PantryActionSharedState } from '#features/pantry/types';
import { allHeld } from './judgeDeduction';

/** Where a use or a waste leaves what its slider is of. */
export interface DeductionLevel {
  level: number;
  /** The highest level an amount can leave it at. */
  max: number;
  /** It is a package, which reads Empty to Full. */
  isPackage: boolean;
  /** It is one of several held, rather than all there is. */
  isOneOfSeveral: boolean;
  /**
   * The amount to take, in the selected unit: what the level takes where the one
   * entered reads as that, since a field holds three places (0.188 of 3/16).
   */
  amount: number;
  /** The amount, in the selected unit, that leaves it at `level`. */
  amountAt: (level: number) => number;
}

interface SliderOf {
  readonly open: OpenPackage;
  readonly unit: TakenIn;
  readonly isPackage: boolean;
}

/**
 * What the slider is of: one of what the unit counts (a jar, an egg, a dozen),
 * else the open package a measure comes out of, else all there is.
 */
function sliderOf(shared: PantryActionSharedState, all: number): SliderOf {
  const { openPackage, isPackaged: isPackage, activeUnitInfo } = shared;
  const step = activeUnitInfo?.step ?? 0;
  if (shared.activeUnitId === shared.trackingUnitId) {
    if (openPackage) return { open: openPackage, unit: 'packages', isPackage };
  } else if (activeUnitInfo?.type === 'COUNT') {
    const one = openPackageOf({
      held: all,
      fullPackages: Math.floor(all),
      started: packagesStarted(all),
      size: null,
    });
    if (one) return { open: one, unit: 'packages', isPackage: false };
  } else if (openPackage && shared.isSizeKnown) {
    // Its share of all there is says what one holds, in any unit.
    const value = all / (openPackage.others + openPackage.left);
    return {
      open: { ...openPackage, size: { value, step } },
      unit: 'contents',
      isPackage,
    };
  }
  const size = { value: all, step };
  return {
    open: { left: 1, level: FULL_LEVEL, others: 0, size },
    unit: 'contents',
    isPackage: false,
  };
}

/**
 * Where taking `amount` of the selected unit leaves the slider; null while
 * nothing says how much of that unit is held.
 */
export function deductionLevelOf(
  amount: number | null,
  shared: PantryActionSharedState,
): DeductionLevel | null {
  const all = allHeld(shared);
  if (all === null || all <= 0) return null;
  const { open: from, unit, isPackage } = sliderOf(shared, all);
  const entered = amount ?? 0;
  const { open, level, max, takenAt } = packageReached(from, entered, unit);
  const amountAt = (next: number) =>
    next === EMPTY_LEVEL && open.others === 0 ? all : takenAt(next);
  const exact = amountAt(level);
  return {
    level,
    max,
    isPackage,
    isOneOfSeveral: from.others > 0,
    amount: isSameQuantity(exact, entered) ? exact : entered,
    amountAt,
  };
}
