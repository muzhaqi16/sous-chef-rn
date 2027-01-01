import type { Diet, Intolerance } from '#domain/diet';
import { isMilderSeverity, isStrictSeverity } from '#domain/dietary';
import type {
  RestrictionKind,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';
import {
  replacingDiets,
  type RestrictionChange,
} from '#features/profile/domain/restrictionChange';

/** An allergen avoided, and why. */
export interface AvoidedAllergen<
  Severity extends RestrictionSeverity = RestrictionSeverity,
> {
  readonly value: Intolerance;
  readonly severity: Severity;
}

/** A catalog food avoided, and why. */
export interface AvoidedFood {
  readonly id: string;
  readonly name: string;
  readonly severity: RestrictionSeverity;
}

/** What a person avoids, each with its own reason. */
export interface Avoided {
  readonly allergens: readonly AvoidedAllergen[];
  readonly foods: readonly AvoidedFood[];
}

/** An answer's restriction on the profile, as the person last saw it. */
export interface SavedAnswer {
  readonly id: string;
  readonly severity: RestrictionSeverity;
  readonly diet?: Diet | null;
}

/** An answer as the person gave it. */
export interface GivenAnswer {
  readonly kind: RestrictionKind;
  /** Null for a diet: nobody is asked how strictly it is kept. */
  readonly severity: RestrictionSeverity | null;
}

export const allergenKey = (value: Intolerance): string =>
  `intolerance:${value}`;

export const foodKey = (id: string): string => `item:${id}`;

interface Restricted {
  diet?: Diet | null;
  intolerance?: Intolerance | null;
  item?: { id: string } | null;
}

/** What tells one answer from another; null for what is no answer here. */
export function answerKeyOf({
  diet,
  intolerance,
  item,
}: Restricted): string | null {
  if (diet) return `diet:${diet}`;
  if (intolerance) return allergenKey(intolerance);
  return item ? foodKey(item.id) : null;
}

/** Each answer of a selection, by its key. */
export const answersOf = ({
  allergens,
  diets = [],
  foods,
}: Avoided & { readonly diets?: readonly Diet[] }): Map<string, GivenAnswer> =>
  new Map<string, GivenAnswer>([
    ...allergens.map(({ value, severity }): [string, GivenAnswer] => [
      allergenKey(value),
      { kind: { intolerance: value }, severity },
    ]),
    ...diets.map((diet): [string, GivenAnswer] => [
      `diet:${diet}`,
      { kind: { diet }, severity: null },
    ]),
    ...foods.map(({ id, severity }): [string, GivenAnswer] => [
      foodKey(id),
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
 * What the person changed, by answer. Only what they were shown or has been
 * saved since (`known`) is changed or removed, from the severity known; an
 * answer never shown that is `held` already is only ever made stricter.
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

/** Each of `restrictions` that is an answer here, by its key. */
const savedByKey = (
  restrictions: readonly (Restricted & SavedAnswer)[],
): Map<string, SavedAnswer> =>
  new Map(
    restrictions.flatMap((row): [string, SavedAnswer][] => {
      const key = answerKeyOf(row);
      return key ? [[key, row]] : [];
    }),
  );

/** What `restrictions` say is avoided: allergens and foods, never a diet or goal. */
export const avoidedIn = (
  restrictions: readonly {
    readonly intolerance: Intolerance | null;
    readonly item: { readonly id: string; readonly name: string } | null;
    readonly severity: RestrictionSeverity;
  }[],
): Avoided => ({
  allergens: restrictions.flatMap(({ intolerance, severity }) =>
    intolerance ? [{ value: intolerance, severity }] : [],
  ),
  foods: restrictions.flatMap(({ item, severity }) =>
    item ? [{ id: item.id, name: item.name, severity }] : [],
  ),
});

/** The answers that differ between what was shown and what was given. */
export function answersDiffering(shown: Avoided, given: Avoided): Set<string> {
  const before = answersOf(shown);
  const after = answersOf(given);
  return new Set(
    [...before.keys(), ...after.keys()].filter(
      key => before.get(key)?.severity !== after.get(key)?.severity,
    ),
  );
}

/**
 * The changes that make what was `shown` what was `given`, by answer. One left
 * as it was stays as another device has made it since.
 */
export function avoidedChanges(
  shown: Avoided,
  given: Avoided,
  restrictions: readonly (Restricted & SavedAnswer)[],
  newId: () => string,
): Map<string, RestrictionChange> {
  const differing = answersDiffering(shown, given);
  const held = savedByKey(restrictions);
  const known = new Map(
    [...answersOf(shown)].flatMap(([key, answer]): [string, SavedAnswer][] => {
      const row = held.get(key);
      return row && answer.severity && differing.has(key)
        ? [[key, { id: row.id, severity: answer.severity }]]
        : [];
    }),
  );
  const changed = new Map(
    [...answersOf(given)].filter(([key]) => differing.has(key)),
  );
  return answersChanged(changed, known, held, newId);
}

/**
 * The changes that make the diets `shown` those `picked`, each new one taking
 * the place of its group's. Another group's that another device has added since
 * stays, and one it has changed is removed only as it was shown.
 */
export const dietChanges = (
  shown: readonly SavedAnswer[],
  picked: readonly Diet[],
  restrictions: readonly (Restricted & SavedAnswer)[],
  newId: () => string,
): RestrictionChange[] =>
  replacingDiets(
    [
      ...answersChanged(
        answersOf({ allergens: [], foods: [], diets: picked }),
        savedByKey(shown),
        savedByKey(restrictions),
        newId,
      ).values(),
    ],
    restrictions,
  );

/** What was an allergy or intolerance, and is now avoided less strictly or not at all. */
export function lessenedIn(shown: Avoided, given: Avoided): Avoided {
  const after = answersOf(given);
  const isLessened = (key: string, was: RestrictionSeverity) => {
    const now = after.get(key)?.severity;
    return isStrictSeverity(was) && (!now || isMilderSeverity(now, was));
  };
  return {
    allergens: shown.allergens.filter(({ value, severity }) =>
      isLessened(allergenKey(value), severity),
    ),
    foods: shown.foods.filter(({ id, severity }) =>
      isLessened(foodKey(id), severity),
    ),
  };
}
