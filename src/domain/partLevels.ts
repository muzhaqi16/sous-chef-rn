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

/** What − and + move an amount by: a quarter where its unit is read in fractions. */
export const amountStepOf = (
  unit: { readonly isDisplayedAsFraction: boolean } | null | undefined,
): number => (unit?.isDisplayedAsFraction ? 1 / 4 : 1);
