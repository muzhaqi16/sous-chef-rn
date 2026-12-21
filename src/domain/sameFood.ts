import { nameKey } from '#domain/nameKey';

/** A food as a pantry, a list line or a recipe names it. */
export interface NamedFood {
  readonly itemId: string | null;
  readonly name: string;
}

/**
 * What a food's name is compared by: its letters and digits, so "Crème
 * fraîche" is "creme fraiche", or as typed where it has none ("🥚").
 */
export const foodNameKey = (name: string): string =>
  nameKey(name) || name.trim();

/**
 * Whether two foods are one where no catalog can say: the same item, or names
 * equal but for capitals, accents, punctuation and spacing. Never a likeness:
 * rice is not rice vinegar.
 */
export const sameFood = (a: NamedFood, b: NamedFood): boolean =>
  (!!a.itemId && a.itemId === b.itemId) ||
  foodNameKey(a.name) === foodNameKey(b.name);
