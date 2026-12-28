import { SAME_QUANTITY_TOLERANCE } from '#domain/quantityText';
import { leftAsRead, PART_USED_FRACTIONS, snapStock } from './stockDisplay';

/**
 * The levels a package's fill is picked from, Empty to Full: a part of one is
 * a fraction the pantry reads it in, so what is picked is what shows after.
 */
export const PACKAGE_LEVELS: readonly number[] = [0, ...PART_USED_FRACTIONS, 1];

export const EMPTY_LEVEL = 0;
export const FULL_LEVEL = PACKAGE_LEVELS.length - 1;

/** What one package holds, in a unit rounded to `step`. */
interface PackageSize {
  readonly value: number;
  readonly step: number;
}

/** The one package of a stack whose fill can be judged by eye. */
export interface OpenPackage {
  /** How much of it is recorded as left, 0 to 1. */
  readonly left: number;
  /** The level that reads as: an index of `PACKAGE_LEVELS`. */
  readonly level: number;
  /** The packages beside it, all unopened. */
  readonly others: number;
  readonly size: PackageSize | null;
}

const levelOf = (left: number, slack = SAME_QUANTITY_TOLERANCE): number =>
  left < slack * 2
    ? EMPTY_LEVEL
    : PACKAGE_LEVELS.indexOf(leftAsRead(Math.min(left, 1), 'COUNT'));

interface PackagedStack {
  /** Its unit is a container (a jar), not a piece, a portion or a measure. */
  readonly isContainer: boolean;
  /** What a package holds is counted (10 cans), so it is counted, not judged. */
  readonly holdsPortions: boolean;
  /** The packages held, a part-used one as its part. */
  readonly held: number;
  /** The unopened ones among them. */
  readonly fullPackages: number;
  /** How many there are, a part-used one counted whole. */
  readonly started: number;
  readonly size: PackageSize | null;
}

/**
 * The package a stack's level is about: the open one, or one of the unopened
 * where none is. Null where no single package can be judged by eye.
 */
export function openPackageOf({
  isContainer,
  holdsPortions,
  held,
  fullPackages,
  started,
  size,
}: PackagedStack): OpenPackage | null {
  const part = snapStock(held - fullPackages);
  if (!isContainer || holdsPortions || held <= 0 || part < 0 || part >= 1) {
    return null;
  }
  // Two part-used ones add up to a part no package is at.
  if (started - fullPackages !== (part === 0 ? 0 : 1)) return null;
  const left = part === 0 ? 1 : part;
  return {
    left,
    level: levelOf(left),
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
  const exact = snapStock((PACKAGE_LEVELS[level] ?? 0) * size.value);
  const rounded = snapStock(Math.round(exact / size.step) * size.step);
  return level !== FULL_LEVEL && levelOf(rounded / size.value) === level
    ? rounded
    : exact;
}

/** The part of the package left at `level`, as recorded at the level it reads as. */
const leftAtLevel = (open: OpenPackage, level: number): number =>
  level === open.level ? open.left : PACKAGE_LEVELS[level] ?? 0;

/** A stack found with its package at `level`, as a count of it states it. */
export function stackAtLevel(
  open: OpenPackage,
  level: number,
): { packages: number; contents: number | null } {
  const contents = contentsAtLevel(open, level);
  return contents === null || !open.size
    ? { packages: open.others + leftAtLevel(open, level), contents: null }
    : {
        packages: open.others + (level === EMPTY_LEVEL ? 0 : 1),
        contents: snapStock(open.others * open.size.value + contents),
      };
}

/** An amount taken from a stack, in packages or in its size's unit. */
export type TakenIn = 'packages' | 'contents';

/** What has to be taken from a package for it to be left at `level`. */
function takenToLevel(open: OpenPackage, level: number, unit: TakenIn): number {
  if (level === open.level) return 0;
  return unit === 'contents'
    ? (contentsAtLevel(open, open.level) ?? 0) -
        (contentsAtLevel(open, level) ?? 0)
    : open.left - leftAtLevel(open, level);
}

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
  return {
    open: into,
    level: Math.min(
      levelOf(snapStock(into.left + gone - packages), slack),
      max,
    ),
    max,
    takenAt: level => snapStock(gone * each + takenToLevel(into, level, unit)),
  };
}
