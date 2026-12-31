import {
  appliedPayload,
  firstIssuePath,
  lastNamedSegment,
} from '#apollo/utils/mutationPayload';
import type {
  LeftOutMeal,
  LeftOutReason,
  NamedMeal,
} from '#features/mealPlan/domain/leftOutMeal';
import {
  ErrorCode,
  type CreateMealPlanInput,
  type CreateMealPlanPayload,
  type CreateMealTemplatePayload,
  type UncopiedMeal,
  type UnsavedMeal,
} from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';

/** Where an answer lists the meals it left out, and the id each would have had. */
const LISTS: ReadonlyArray<{
  field:
    | (keyof CreateMealPlanPayload & 'uncopiedMeals')
    | (keyof CreateMealTemplatePayload & 'unsavedMeals');
  id: keyof UncopiedMeal | keyof UnsavedMeal;
}> = [
  { field: 'uncopiedMeals', id: 'mealPlanItemId' },
  { field: 'unsavedMeals', id: 'mealTemplateItemId' },
];

/** The plan's days, which a copied meal can fall outside of. */
const DAY_FIELDS: ReadonlySet<string | null> = new Set<
  keyof CreateMealPlanInput
>(['startsOn', 'endsOn']);

const reasonOf = (failure: unknown): LeftOutReason => {
  if (!isRecord(failure)) return 'refused';
  switch (failure.code) {
    case ErrorCode.NotFound:
      return 'recipeGone';
    case ErrorCode.Conflict:
      return 'slotTaken';
    case ErrorCode.ValidationFailed:
      return DAY_FIELDS.has(lastNamedSegment(firstIssuePath(failure.issues)))
        ? 'refused'
        : 'recipeNotShared';
    default:
      return 'refused';
  }
};

/** Why the server made a plan or template without each meal, by the meal's id. */
export function leftOutReasonsIn(
  data: unknown,
): ReadonlyMap<string, LeftOutReason> {
  const payload: unknown = appliedPayload(data);
  const reasons = new Map<string, LeftOutReason>();
  if (!isRecord(payload)) return reasons;
  for (const { field, id } of LISTS) {
    const listed: unknown = payload[field];
    if (!Array.isArray(listed)) continue;
    for (const entry of listed as readonly unknown[]) {
      if (!isRecord(entry)) continue;
      const mealId = entry[id];
      if (typeof mealId === 'string') {
        reasons.set(mealId, reasonOf(entry.failure));
      }
    }
  }
  return reasons;
}

/**
 * The meals an answer says the plan or template was made without, as `mealOf`
 * names each; one it does not know was never shown in it.
 */
export const leftOutIn = (
  data: unknown,
  mealOf: (id: string) => NamedMeal | null | undefined,
): LeftOutMeal[] =>
  [...leftOutReasonsIn(data)].flatMap(([id, reason]) => {
    const meal = mealOf(id);
    return meal ? [{ meal, reason }] : [];
  });
