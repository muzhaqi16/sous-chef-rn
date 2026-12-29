import {
  EMPTY_LEVEL,
  FULL_LEVEL,
  PART_LEVELS,
  partLevelOf,
} from '#domain/partLevels';
import { SAME_QUANTITY_TOLERANCE } from '#domain/quantityText';
import type { PantryItem, StackUnit } from './pantryItem';
import { snapStock } from './stockDisplay';

/** What one package holds, in a unit rounded to `step`. */
interface PackageSize {
  readonly value: number;
  readonly step: number;
}

/** The one of a stack that is part used, or the next to be: a jar, an egg. */
export interface OpenPackage {
  /** How much of it is recorded as left, 0 to 1. */
  readonly left: number;
  /** The level that reads as: an index of `PART_LEVELS`. */
  readonly level: number;
  /** The packages beside it, all unopened. */
  readonly others: number;
  readonly size: PackageSize | null;
}

/** What a size is known by on a stack: what its packages all hold, and its unit. */
type SizedStack = Pick<
  PantryItem,
  'heldQuantity' | 'fullPackages' | 'netWeightUnit'
>;

/** What one package of a stack holds, as its unit is rounded; null unsized. */
export const sizeIn = (
  { netWeightUnit }: Pick<PantryItem, 'netWeightUnit'>,
  size: number | null,
): PackageSize | null =>
  size !== null && size > 0 && netWeightUnit
    ? { value: size, step: netWeightUnit.step }
    : null;

/** The one of a stack a level is about ({@link openPackageOf}), from its packages. */
export const openOneOf = (
  stack: SizedStack,
  { started, size }: { readonly started: number; readonly size: number | null },
): OpenPackage | null =>
  openPackageOf({
    held: stack.heldQuantity,
    fullPackages: stack.fullPackages,
    started,
    size: sizeIn(stack, size),
  });

/** Whether one of a stack holds something: a jar, a pack of 10, 1 pc of 900 g. */
export const isPackaged = ({
  unit,
  netWeight,
  portionUnitId,
}: Pick<PantryItem, 'netWeight' | 'portionUnitId'> & {
  readonly unit: Pick<StackUnit, 'isContainer'>;
}): boolean => unit.isContainer || netWeight !== null || portionUnitId !== null;

/** One nobody opened, or anything whole, holding `size`. */
export const sealed = (size: PackageSize | null): OpenPackage => ({
  left: 1,
  level: FULL_LEVEL,
  others: 0,
  size,
});

const roundedTo = (step: number, amount: number): number =>
  step > 0 ? snapStock(Math.round(amount / step) * step) : amount;

interface PackagedStack {
  /** The packages held, a part-used one as its part. */
  readonly held: number;
  /** The unopened ones among them. */
  readonly fullPackages: number;
  /** How many there are, a part-used one counted whole. */
  readonly started: number;
  readonly size: PackageSize | null;
}

/**
 * The one a level is about: the open one, or one of the unopened where none is.
 * Null where it is no one of them.
 */
export function openPackageOf({
  held,
  fullPackages,
  started,
  size,
}: PackagedStack): OpenPackage | null {
  const part = snapStock(held - fullPackages);
  if (held <= 0 || part < 0 || part >= 1) return null;
  // Two part-used ones add up to a part no package is at.
  if (started - fullPackages !== (part === 0 ? 0 : 1)) return null;
  const left = part === 0 ? 1 : part;
  return {
    left,
    level: partLevelOf(left),
    others: part === 0 ? fullPackages - 1 : fullPackages,
    size: size && size.value > 0 ? size : null,
  };
}

/**
 * What the package holds at `level`, in its size's unit: as recorded at the
 * level it reads as, else rounded as that unit is, where that still reads as
 * the level (2 fl oz by the half has no 7/8). Null with no size known.
 */
export function contentsAtLevel(
  { left, level: recorded, size }: OpenPackage,
  level: number,
): number | null {
  if (!size) return null;
  if (level === recorded) return snapStock(left * size.value);
  const exact = snapStock((PART_LEVELS[level] ?? 0) * size.value);
  const rounded = roundedTo(size.step, exact);
  return level !== FULL_LEVEL && partLevelOf(rounded / size.value) === level
    ? rounded
    : exact;
}

/** The part of the package left at `level`, as recorded at the level it reads as. */
export const leftAtLevel = (open: OpenPackage, level: number): number =>
  level === open.level ? open.left : PART_LEVELS[level] ?? 0;

/** An amount taken from a stack, in packages or in its size's unit. */
export type TakenIn = 'packages' | 'contents';

/** The package an amount taken ends in. */
interface PackageReached {
  /** That package as it is before the amount, with the ones left beside it. */
  readonly open: OpenPackage;
  /** The level the amount leaves it at. */
  readonly level: number;
  /** The highest level an amount can leave it at: one just opened is not full. */
  readonly max: number;
  /** The amount that leaves it at another. */
  readonly takenAt: (level: number) => number;
}

/** Where `taken` ends: the open package goes first, then each unopened one. */
export function packageReached(
  open: OpenPackage,
  taken: number,
  unit: TakenIn,
): PackageReached {
  const each = unit === 'contents' && open.size ? open.size.value : 1;
  const packages = snapStock(taken / each);
  // An amount is entered to three places: one that reads as all of a package
  // ends in it, never a hair into the next.
  const slack = SAME_QUANTITY_TOLERANCE * Math.max(1, 1 / each);
  const opened = Math.min(
    Math.max(0, Math.ceil(snapStock(packages - open.left - slack))),
    open.others,
  );
  const into: OpenPackage =
    opened === 0
      ? open
      : { ...open, left: 1, level: FULL_LEVEL, others: open.others - opened };
  // The packages emptied on the way to it.
  const gone = opened === 0 ? 0 : open.left + opened - 1;
  const max = opened === 0 ? open.level : FULL_LEVEL - 1;
  const takenAt = (level: number): number => {
    const exact = snapStock(
      (gone + into.left - leftAtLevel(into, level)) * each,
    );
    if (unit === 'packages' || !open.size || level === EMPTY_LEVEL)
      return exact;
    // Rounded as its unit is, where that still leaves it at the level.
    const rounded = roundedTo(open.size.step, exact);
    const left = snapStock(into.left + gone - rounded / each);
    return partLevelOf(left) === level ? rounded : exact;
  };
  return {
    open: into,
    level: Math.min(
      partLevelOf(snapStock(into.left + gone - packages), slack),
      max,
    ),
    max,
    takenAt,
  };
}
