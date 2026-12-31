import type { Diet, Intolerance } from '#domain/diet';

/** What a recipe's tags say: the diets it keeps, and what it is flagged for. */
export interface RecipeTags {
  readonly diets: readonly Diet[];
  readonly intolerances: readonly Intolerance[];
}

/** A diet or an intolerance a dinner must respect; any other is not a tag. */
export interface AvoidedByTag {
  readonly diet: Diet | null;
  readonly intolerance: Intolerance | null;
}

const PLANT_DIETS: readonly Diet[] = [
  'VEGAN',
  'VEGETARIAN',
  'LACTO_VEGETARIAN',
  'OVO_VEGETARIAN',
];

/**
 * The tags that keep a diet beside its own, as the server screens its
 * suggestions. The ingredient check drops the eggs or dairy of a vegetarian
 * recipe for a person who takes only one of them.
 */
const ALSO_KEPT_BY: Partial<Record<Diet, readonly Diet[]>> = {
  VEGETARIAN: PLANT_DIETS,
  LACTO_VEGETARIAN: ['VEGETARIAN', 'VEGAN'],
  OVO_VEGETARIAN: ['VEGETARIAN', 'VEGAN'],
  PESCETARIAN: PLANT_DIETS,
};

const keeps = (tags: readonly Diet[], diet: Diet): boolean =>
  tags.includes(diet) ||
  (ALSO_KEPT_BY[diet] ?? []).some(stricter => tags.includes(stricter));

/**
 * Whether a recipe's tags suit every restriction: it states each diet held, or
 * a stricter one, and is flagged for no intolerance held.
 */
export const suitsByTags = (
  { diets, intolerances }: RecipeTags,
  restrictions: readonly AvoidedByTag[],
): boolean =>
  restrictions.every(
    ({ diet, intolerance }) =>
      (diet === null || keeps(diets, diet)) &&
      (intolerance === null || !intolerances.includes(intolerance)),
  );

/**
 * What the server found in a recipe's ingredients for a household: nothing,
 * something a restriction avoids, or no answer, which is never "nothing".
 */
export type DietaryVerdict = 'clear' | 'flagged' | 'unchecked';

/** What was found in each recipe considered, by recipe id. */
export type DietaryVerdicts = ReadonlyMap<string, DietaryVerdict>;
