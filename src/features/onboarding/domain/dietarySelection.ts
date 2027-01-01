import type { Diet } from '#domain/diet';
import type { ReligiousDiet } from '#entities/account/domain/account';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';
import type {
  Avoided,
  AvoidedAllergen,
  GivenAnswer,
  SavedAnswer,
} from '#features/profile/domain/dietaryAnswers';

/** How firmly an allergen is avoided: an allergy, or an intolerance. */
export type AllergenSeverity = Extract<
  RestrictionSeverity,
  'ALLERGY' | 'INTOLERANCE'
>;

/** What the dietary step holds until Continue. */
export interface DietarySelection extends Avoided {
  readonly allergens: readonly AvoidedAllergen<AllergenSeverity>[];
  /** One animal-food diet and one eating style at most (`withDietPicked`). */
  readonly diets: readonly Diet[];
  /** Private to the user; null when none. */
  readonly religiousDiet: ReligiousDiet | null;
}

/** What the profile holds of the step's answers, each with its restriction by key. */
export interface HeldAnswers extends DietarySelection {
  readonly saved: ReadonlyMap<string, SavedAnswer>;
}

/**
 * Whether an answer the step showed or saved, left as it was by the person, is
 * held another way or not at all. A diet is shown without its severity.
 */
export const isHeldOtherwise = (
  given: ReadonlyMap<string, GivenAnswer>,
  shown: ReadonlyMap<string, SavedAnswer>,
  held: ReadonlyMap<string, SavedAnswer>,
): boolean =>
  [...shown].some(([key, { severity }]) => {
    const answer = given.get(key);
    if (!answer) return false;
    const row = held.get(key);
    if (answer.severity === null) return !row;
    return answer.severity === severity && row?.severity !== severity;
  });
