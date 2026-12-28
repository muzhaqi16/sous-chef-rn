import {
  EMPTY_LEVEL,
  packageReached,
  type OpenPackage,
  type TakenIn,
} from '#entities/pantryItem/domain/openPackage';
import { snapStock } from '#entities/pantryItem/domain/stockDisplay';
import { SAME_QUANTITY_TOLERANCE } from '#domain/quantityText';
import type { PantryActionSharedState } from '#features/pantry/types';
import { allHeld } from './judgeDeduction';
import { packageLevelWords } from './packageLevelWords';

/** The level a use or a waste leaves the package it ends in at. */
export interface DeductionLevel {
  level: number;
  /** The highest level an amount can leave it at. */
  max: number;
  /** The packages left beside it, all unopened. */
  others: number;
  /** The level in words. */
  words: string;
  /**
   * The amount to take, in the selected unit: what the level takes where the one
   * entered reads as that, since a field holds three places (0.188 of 3/16).
   */
  amount: number;
  /** The amount, in the selected unit, that leaves the package at `level`. */
  amountAt: (level: number) => number;
}

/** What the selected unit counts of the package: a tablespoon is neither. */
const takenIn = (
  open: OpenPackage,
  shared: PantryActionSharedState,
): TakenIn | null => {
  if (shared.estimate) return null;
  if (shared.activeUnitId === shared.trackingUnitId) return 'packages';
  return open.size && shared.activeUnitId === shared.netWeightUnitId
    ? 'contents'
    : null;
};

/**
 * The package `amount` of the selected unit ends in, and what it leaves there;
 * null where the stack has none to judge, or the unit measures something else.
 */
export function deductionLevelOf(
  amount: number | null,
  shared: PantryActionSharedState,
): DeductionLevel | null {
  const unit = shared.openPackage && takenIn(shared.openPackage, shared);
  if (!shared.openPackage || !unit) return null;
  const entered = amount ?? 0;
  const { open, level, max, takenAt } = packageReached(
    shared.openPackage,
    entered,
    unit,
  );
  const amountAt = (next: number) =>
    (next === EMPTY_LEVEL && open.others === 0 ? allHeld(shared) : null) ??
    takenAt(next);
  const exact = amountAt(level);
  return {
    level,
    max,
    others: open.others,
    words: packageLevelWords(open, level, shared.netWeightUnit ?? null),
    amount:
      snapStock(Math.abs(exact - entered)) <= SAME_QUANTITY_TOLERANCE
        ? exact
        : entered,
    amountAt,
  };
}
