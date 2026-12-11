import type { Diet, Intolerance } from '#domain/diet';
import type { ReligiousDiet } from '#entities/account/domain/account';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';

/** How firmly an allergen is avoided: an allergy, or an intolerance. */
export type AllergenSeverity = Extract<
  RestrictionSeverity,
  'ALLERGY' | 'INTOLERANCE'
>;

/** What the dietary step holds until Continue. */
export interface DietarySelection {
  readonly allergens: readonly {
    readonly value: Intolerance;
    readonly severity: AllergenSeverity;
  }[];
  /** One animal-food diet and one eating style at most (`withDietPicked`). */
  readonly diets: readonly Diet[];
  /** Foods to avoid, each with the severity the avoid sheet chose. */
  readonly foods: readonly {
    readonly id: string;
    readonly name: string;
    readonly severity: RestrictionSeverity;
  }[];
  /** Private to the user; null when none. */
  readonly religiousDiet: ReligiousDiet | null;
}
