import {
  readingOf,
  type MeasureReadingShape,
  type MeasureShape,
  type ReadingSystem,
  type UnitType,
} from '#domain/measure';
import { PART_FRACTIONS, SEEN_WINDOW } from '#domain/partLevels';

type UnitShape = { id: string; symbol: string };

/** What says whether a unit is a count multiple of another (a dozen of pieces). */
export interface CountUnitShape {
  type: UnitType;
  hasStandardCountFactor: boolean;
  baseUnitId?: string | null;
  conversionFactor: number;
}

/** A stack's display unit, as `shownStock` reads it. */
export type DisplayUnitShape = UnitShape &
  CountUnitShape & { commonFractions?: readonly number[] | null };

/** The fractions a dozen that states none is shown in (the API's glyph set). */
const DEFAULT_COMMON_FRACTIONS = [1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4];

/** How far a stated common fraction may sit from the one it names (0.333 is ⅓). */
const FRACTION_WINDOW = 0.002;

/** The API's `WHOLE_PACKAGE_SLACK`: a third typed three times leaves 1.000001, which is one. */
const WHOLE_WINDOW = 1e-5;

const STOCK_NOISE_SCALE = 1e9;

/** A typed fraction of a multiple is exact to three decimals: 0.333 doz is 4 pc. */
const ENTRY_STEP = 0.001;

const wholeWithin = (value: number, window: number): number | null => {
  const whole = Math.round(value);
  return Math.abs(value - whole) <= window ? whole : null;
};

/**
 * The factor of `unit` when it is a count multiple of `baseUnitId` (12 for a
 * dozen of pieces): a standard count unit with that base and a factor over 1.
 */
export function countFactorOver(
  unit: CountUnitShape,
  baseUnitId: string | undefined,
): number | null {
  return baseUnitId !== undefined &&
    unit.type === 'COUNT' &&
    unit.hasStandardCountFactor &&
    unit.baseUnitId === baseUnitId &&
    unit.conversionFactor > 1
    ? unit.conversionFactor
    : null;
}

/**
 * An amount entered in a unit `factor` times the stack's own, in the stack's
 * own. A dozen is restated as the API does (`inBaseCount`): the whole count a
 * typed fraction stands for, never zero.
 */
export function inCountedUnit(amount: number, factor: number): number {
  if (factor === 1) return amount;
  const count = amount * factor;
  const whole = wholeWithin(count, factor * ENTRY_STEP);
  return whole !== null && whole >= 1 ? whole : count;
}

/** The base counts, out of `factor`, a common fraction names exactly: 3 4 6 8 9 of 12. */
function wholeParts(unit: DisplayUnitShape, factor: number): Set<number> {
  const listed =
    unit.commonFractions && unit.commonFractions.length > 0
      ? unit.commonFractions
      : DEFAULT_COMMON_FRACTIONS;
  const parts = new Set<number>();
  for (const fraction of listed) {
    const part = Math.round(fraction * factor);
    if (part > 0 && part < factor) {
      if (Math.abs(part / factor - fraction) <= FRACTION_WINDOW)
        parts.add(part);
    }
  }
  return parts;
}

/**
 * What a stack holds as it is shown, by the API's rule (`displayAmountOf`): in
 * its display unit when that is a count multiple of the unit it counts in and
 * the amount is whole or an exact common fraction of it (2 doz, 2⅔ doz),
 * otherwise in the unit it counts in (11 pc). Never a decimal of a dozen.
 */
export function shownStock<
  Unit extends UnitShape,
  Shown extends DisplayUnitShape,
>(
  held: number,
  unit: Unit,
  displayUnit: Shown | null | undefined,
): { quantity: number; unit: Unit | Shown } {
  const own = { quantity: held, unit };
  if (!displayUnit) return own;
  const factor = countFactorOver(displayUnit, unit.id);
  if (factor === null) return own;
  const count = wholeWithin(held, WHOLE_WINDOW);
  if (count === null || count <= 0) return own;
  const rest = count % factor;
  if (rest !== 0 && !wholeParts(displayUnit, factor).has(rest)) return own;
  return { quantity: count / factor, unit: displayUnit };
}

/** What a stack holds inside, in the unit it states it in. */
export interface HeldInside<Unit> {
  left: number;
  unit: Unit;
}

interface AmountLeftSource<Shown, Inside> {
  held: number;
  /**
   * The unopened packages among `held` (`stockBreakdown.fullPackages`), so two
   * half-used bags read as part-used though they add up to one. Unknown, a
   * whole `held` reads as unopened.
   */
  fullPackages?: number | null;
  /** `held` as the stack shows it: `shownStock`, or an amount stated in that form. */
  shown: { quantity: number; unit: Shown };
  trackingType: UnitType | null | undefined;
  commonFractions?: readonly number[] | null;
  portions?: HeldInside<Inside> | null;
  netWeight?: HeldInside<Inside> | null;
}

/**
 * The unopened packages once a local write moves `held` from `before` to
 * `after`. The server draws part-used packages first, so a use takes whole ones
 * only once none is left; packages added arrive whole. Null while unknown.
 */
export function fullPackagesAfter(
  full: number | null | undefined,
  before: number,
  after: number,
): number | null {
  if (full == null) return null;
  return after >= before
    ? full + Math.floor(after - before + WHOLE_WINDOW)
    : Math.min(full, Math.floor(after + WHOLE_WINDOW));
}

/** The API's `snapStock`: a stored amount without float noise below the ninth decimal. */
export const snapStock = (value: number): number =>
  Math.round(value * STOCK_NOISE_SCALE) / STOCK_NOISE_SCALE + 0;

/**
 * The API's `settledStock`: what a move leaves, `perPackage` of it to a package,
 * is whole packages, or none, when that close to them. Any other amount stays
 * unrounded, so a third of a package still weighs a third.
 */
export function settledStock(held: number, perPackage = 1): number {
  const whole = wholeWithin(held / perPackage, WHOLE_WINDOW);
  return whole === null ? held : whole * perPackage + 0;
}

/**
 * What one batch holds after a draw on what is inside it: one batch is one
 * package size, so its packages scale with its contents (56 of 64 fl oz is
 * 0.875 carton). Across batches only the server knows which package was drawn.
 */
export const heldAfterDraw = (
  held: number,
  insideBefore: number,
  insideAfter: number,
): number => snapStock(settledStock((held * insideAfter) / insideBefore));

/** The API's `countOf`: packages held, a part-used one counted whole; 0 when none is. */
export const packagesStarted = (held: number): number =>
  Math.max(0, Math.ceil(settledStock(held)));

/**
 * The API's `nearestCommonFraction`: a part never rounds to 0 or up to a whole,
 * and part-used packages that come to whole ones (two halves) read as that.
 */
function nearestCommonFraction(
  held: number,
  listed: readonly number[] | null | undefined,
): number {
  const snapped = snapStock(held);
  const whole = Math.floor(snapped);
  const part = snapStock(snapped - whole);
  if (part === 0) return whole;
  const fractions = listed && listed.length > 0 ? listed : PART_FRACTIONS;
  return (
    whole +
    fractions.reduce((best, fraction) =>
      Math.abs(fraction - part) < Math.abs(best - part) ? fraction : best,
    )
  );
}

/**
 * What a person reads as left, by the API's rule (`amountLeftBasis`): whole
 * packages as the stack shows them, a part-used one in what is inside, portions
 * before a net weight, else a fraction of the package. A stack counted by weight
 * or volume has no package to part-use.
 */
export function amountLeftOf<Shown, Inside>({
  held,
  fullPackages,
  shown,
  trackingType,
  commonFractions,
  portions,
  netWeight,
}: AmountLeftSource<Shown, Inside>):
  | { quantity: number; unit: Shown }
  | { quantity: number; unit: Inside } {
  const isMeasure = trackingType === 'WEIGHT' || trackingType === 'VOLUME';
  const partUsed =
    wholeWithin(held, WHOLE_WINDOW) === null ||
    (fullPackages != null && held > fullPackages + WHOLE_WINDOW);
  if (isMeasure || !partUsed) return shown;
  if (portions) return { quantity: portions.left, unit: portions.unit };
  if (netWeight) return { quantity: netWeight.left, unit: netWeight.unit };
  return {
    quantity: nearestCommonFraction(held, commonFractions),
    unit: shown.unit,
  };
}

/**
 * What is left as a person reads it: a count is whole or a common fraction,
 * never a decimal (9 7/8 cans, not 9.933), and any left is never none.
 */
export function leftAsRead(
  quantity: number,
  type: UnitType | null | undefined,
): number {
  if (type !== 'COUNT') return quantity;
  const whole = wholeWithin(quantity, SEEN_WINDOW);
  return whole !== null && whole > 0
    ? whole
    : nearestCommonFraction(quantity, null);
}

/** A stack's amount left in the reader's system, as every screen shows it. */
export function leftReadingOf<R extends MeasureReadingShape>(
  { amountLeft }: { readonly amountLeft: MeasureShape<R> },
  system: ReadingSystem,
): R {
  const reading = readingOf(amountLeft, system);
  return { ...reading, value: leftAsRead(reading.value, reading.type) };
}

/** Whether a stack has run out: nothing of it is held, though another may hold its food. */
export const hasRunOut = ({
  heldQuantity,
}: {
  heldQuantity: number;
}): boolean => heldQuantity <= 0;

/**
 * The API's one "low on stock" rule (`isLowOnStock`, behind `isLowStock`, the
 * low-stock count and filter): empty, or at or under its minimum, exactly; a
 * null minimum never matches.
 */
export const isLowOnStock = ({
  heldQuantity,
  minQuantity,
}: {
  heldQuantity: number;
  minQuantity: number | null;
}): boolean =>
  hasRunOut({ heldQuantity }) ||
  (minQuantity !== null && heldQuantity <= minQuantity);
