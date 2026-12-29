import type { UnitType } from '#domain/measure';
import type { Unit } from '#domain/reference';
import { EMPTY_LEVEL, type PartOf } from '#domain/partLevels';
import { isSameQuantity } from '#domain/quantityText';
import {
  isPackaged,
  openOneOf,
  openPackageOf,
  packageReached,
  sealed,
  type OpenPackage,
  type TakenIn,
} from './openPackage';
import { areOneSize, packagesIn, purchasesOf } from './packages';
import type { PantryItemBatch, StackWithUnit } from './pantryItem';
import { packagesStarted } from './stockDisplay';

/** The stock a use or a waste takes from, in the unit its amount is in. */
export interface TakenFrom {
  /** All there is, in the unit. */
  readonly all: number;
  readonly unit: { readonly type: UnitType; readonly step: number } | null;
  /** The unit is the one the stack counts in. */
  readonly isOwnUnit: boolean;
  /** The one in use, or next to be; null where no single one is. */
  readonly open: OpenPackage | null;
  /** One of the stack holds something: a jar, a pack of 10. */
  readonly isPackaged: boolean;
  /** Each holds as much of the unit as the next. */
  readonly isOneSize: boolean;
}

/** A stack as an amount of `all` it holds of `unit` is taken from it. */
export function takenFromStack(
  stack: StackWithUnit,
  batches: readonly PantryItemBatch[],
  { all, unit }: { readonly all: number; readonly unit: Unit | null },
): TakenFrom {
  return {
    all,
    unit,
    isOwnUnit: unit?.id === stack.unit.id,
    open:
      stack.unit.type === 'COUNT'
        ? openOneOf(stack, packagesIn(stack, batches))
        : null,
    isPackaged: isPackaged(stack),
    isOneSize: areOneSize(stack, purchasesOf(stack, batches)),
  };
}

/** Where a use or a waste leaves what its slider is over. */
export interface DeductionLevel {
  readonly level: number;
  /** The highest level an amount can leave it at. */
  readonly max: number;
  readonly of: PartOf;
  /** It is one of several held, rather than all there is. */
  readonly isOneOfSeveral: boolean;
  /**
   * The amount to take: what the level takes where the one entered reads as
   * that, since a field holds three places (0.188 of 3/16).
   */
  readonly amount: number;
  /** The amount that leaves it at `level`. */
  readonly amountAt: (level: number) => number;
}

interface SliderOver {
  readonly open: OpenPackage;
  readonly takenIn: TakenIn;
  readonly of: PartOf;
}

/**
 * What the slider is over: one of what the unit counts (a jar, an egg, a
 * dozen), else the open package a measure comes out of, else all there is.
 */
function sliderOver({
  all,
  unit,
  isOwnUnit,
  open,
  isPackaged: holdsSome,
  isOneSize,
}: TakenFrom): SliderOver {
  const one = holdsSome ? 'package' : 'one';
  const step = unit?.step ?? 0;
  if (isOwnUnit) {
    if (open) return { open, takenIn: 'packages', of: one };
  } else if (unit?.type === 'COUNT') {
    const counted = openPackageOf({
      held: all,
      fullPackages: Math.floor(all),
      started: packagesStarted(all),
      size: null,
    });
    if (counted) return { open: counted, takenIn: 'packages', of: 'one' };
  } else if (open && isOneSize) {
    // Its share of all there is says what one holds, in any unit.
    const value = all / (open.others + open.left);
    const sized = { ...open, size: { value, step } };
    return { open: sized, takenIn: 'contents', of: one };
  }
  return { open: sealed({ value: all, step }), takenIn: 'contents', of: 'all' };
}

/** Where taking `amount` leaves the slider; null with nothing to take from. */
export function deductionLevelOf(
  amount: number | null,
  from: TakenFrom,
): DeductionLevel | null {
  const { all } = from;
  if (all <= 0) return null;
  const { open: first, takenIn, of } = sliderOver(from);
  const entered = amount ?? 0;
  const { open, level, max, takenAt } = packageReached(first, entered, takenIn);
  const amountAt = (next: number) =>
    next === EMPTY_LEVEL && open.others === 0 ? all : takenAt(next);
  const exact = amountAt(level);
  return {
    level,
    max,
    of,
    isOneOfSeveral: first.others > 0,
    amount: isSameQuantity(exact, entered) ? exact : entered,
    amountAt,
  };
}
