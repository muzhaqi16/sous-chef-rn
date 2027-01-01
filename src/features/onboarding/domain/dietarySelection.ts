import type { Diet, Intolerance } from '#domain/diet';
import { isMilderSeverity } from '#domain/dietary';
import type { ReligiousDiet } from '#entities/account/domain/account';
import type {
  RestrictionKind,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';
import type { RestrictionChange } from '#features/profile/domain/restrictionChange';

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

/** An answer's restriction on the profile, as the step last knew it. */
export interface SavedAnswer {
  readonly id: string;
  readonly severity: RestrictionSeverity;
  readonly diet?: Diet | null;
}

/** What the profile holds of the step's answers, each with its restriction by key. */
export interface HeldAnswers extends DietarySelection {
  readonly saved: ReadonlyMap<string, SavedAnswer>;
}

/** An answer as the person gave it. */
export interface GivenAnswer {
  readonly kind: RestrictionKind;
  /** Null for a diet: the step doesn't ask how strictly it is kept. */
  readonly severity: RestrictionSeverity | null;
}

/** What tells one answer from another; null for what the step doesn't ask. */
export function answerKeyOf(restriction: {
  diet?: Diet | null;
  intolerance?: Intolerance | null;
  item?: { id: string } | null;
}): string | null {
  if (restriction.diet) return `diet:${restriction.diet}`;
  if (restriction.intolerance) return `intolerance:${restriction.intolerance}`;
  return restriction.item ? `item:${restriction.item.id}` : null;
}

/** Each answer of a selection, by its key. */
export const answersOf = ({
  allergens,
  diets,
  foods,
}: DietarySelection): Map<string, GivenAnswer> =>
  new Map<string, GivenAnswer>([
    ...allergens.map(({ value, severity }): [string, GivenAnswer] => [
      `intolerance:${value}`,
      { kind: { intolerance: value }, severity },
    ]),
    ...diets.map((diet): [string, GivenAnswer] => [
      `diet:${diet}`,
      { kind: { diet }, severity: null },
    ]),
    ...foods.map(({ id, severity }): [string, GivenAnswer] => [
      `item:${id}`,
      { kind: { item: id }, severity },
    ]),
  ]);

/** A new restriction for an answer: a diet is a preference until its severity is set. */
export const addOf = (
  { kind, severity }: GivenAnswer,
  id: string,
): RestrictionChange => ({
  type: 'add',
  id,
  restriction: kind,
  severity: severity ?? 'PREFERENCE',
});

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

/**
 * What the person changed, by answer. Only what the step showed or has saved
 * since (`known`) is changed or removed, from the severity known; an answer it
 * never showed that is `held` already is only ever made stricter.
 */
export function answersChanged(
  given: ReadonlyMap<string, GivenAnswer>,
  known: ReadonlyMap<string, SavedAnswer>,
  held: ReadonlyMap<string, SavedAnswer>,
  newId: () => string,
): Map<string, RestrictionChange> {
  const changes = new Map<string, RestrictionChange>();
  for (const [key, own] of known) {
    const answer = given.get(key);
    const id = held.get(key)?.id ?? own.id;
    const seen = own.severity;
    if (!answer) {
      changes.set(key, { type: 'remove', id, seen });
    } else if (answer.severity && answer.severity !== seen) {
      const { severity } = answer;
      changes.set(key, { type: 'severity', id, severity, seen });
    }
  }
  for (const [key, answer] of given) {
    if (known.has(key)) continue;
    const row = held.get(key);
    const { severity } = answer;
    if (!row) {
      changes.set(key, addOf(answer, newId()));
    } else if (severity && isMilderSeverity(row.severity, severity)) {
      const { id, severity: seen } = row;
      changes.set(key, { type: 'severity', id, severity, seen });
    }
  }
  return changes;
}
