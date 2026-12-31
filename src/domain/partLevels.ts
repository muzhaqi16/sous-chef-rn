import { SAME_QUANTITY_TOLERANCE } from './quantityText';
import { splitsOne, toWholeOnes } from './wholeOnes';

/** The parts of one an amount is picked in and read as, least to most. */
export const PART_FRACTIONS: readonly number[] = [
  1 / 8,
  1 / 4,
  1 / 3,
  1 / 2,
  2 / 3,
  3 / 4,
  7 / 8,
];

/** The stops of a slider over one whole: none of it, each part, all of it. */
export const PART_LEVELS: readonly number[] = [0, ...PART_FRACTIONS, 1];

export const EMPTY_LEVEL = 0;
export const FULL_LEVEL = PART_LEVELS.length - 1;

/**
 * What − and + move an amount by: a quarter where its unit is read in
 * fractions. Where that splits a `wholeOne`, about one of the unit.
 */
export function amountStepOf(
  unit: Pick<AmountUnit, 'isDisplayedAsFraction'> | null | undefined,
  wholeOne: number | null = null,
): number {
  const step = unit?.isDisplayedAsFraction ? 1 / 4 : 1;
  return wholeOne !== null && splitsOne(step, wholeOne)
    ? Math.max(wholeOne, toWholeOnes(1, wholeOne))
    : step;
}

/** How far an amount may sit from a whole one and read as it: no one sees a hundredth of a can. */
export const SEEN_WINDOW = 0.01;

/** The level a part of one reads as: any left is never none, and barely any gone is all of it. */
export function partLevelOf(
  part: number,
  slack = SAME_QUANTITY_TOLERANCE,
): number {
  if (part < slack * 2) return EMPTY_LEVEL;
  if (part >= 1 - SEEN_WINDOW) return FULL_LEVEL;
  const distance = (fraction: number) => Math.abs(fraction - part);
  const nearest = PART_FRACTIONS.reduce((best, fraction) =>
    distance(fraction) < distance(best) ? fraction : best,
  );
  return PART_LEVELS.indexOf(nearest);
}

/** An amount as so many with a last one, which can be a part: 1 1/2 is two, the last at ½. */
export function lastOneOf(amount: number): {
  /** The whole ones before it. */
  readonly others: number;
  readonly level: number;
} {
  const others = Math.max(0, Math.ceil(amount - SAME_QUANTITY_TOLERANCE) - 1);
  return { others, level: partLevelOf(amount - others) };
}

/** The unit an amount is in, as its input reads it. */
export interface AmountUnit {
  readonly isDisplayedAsFraction: boolean;
  readonly isContainer: boolean;
  /** The step an amount in it is rounded to (1 for g, 0.01 for a jar). */
  readonly step: number;
}

/** What a slider is over: one that holds something, one of anything else, or all there is. */
export type PartOf = 'package' | 'one' | 'all';

/** Whether a part of one of the unit is an amount: half a jar, never half a gram. */
export const takesParts = (unit: AmountUnit | null): boolean =>
  unit === null || unit.step < 1;

/** An amount whose last one is at `level`, in whole ones of what is never split: 1/6 of a dozen eggs, not 1/8. */
export function amountAtLevel(
  others: number,
  level: number,
  wholeOne: number | null,
): number {
  const amount = others + (PART_LEVELS[level] ?? 0);
  return wholeOne === null ? amount : toWholeOnes(amount, wholeOne);
}
