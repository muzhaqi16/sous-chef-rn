import { generateEntityId } from '#utils/generateEntityId';
import { addDaysToKey, daysBetweenKeys } from '#domain/dateKey';
import { mealReferenceOf } from '#features/mealPlan/utils/mealReference';
import type {
  MealPlan,
  NewMealPlan,
  NewPlannedMeal,
  PlannedMeal,
} from '#entities/mealPlan/domain/mealPlan';

/** A meal as a plan's copy or a template cut from it reads it. */
export type SourceMeal = Pick<
  PlannedMeal,
  | 'id'
  | 'plannedOn'
  | 'mealType'
  | 'servings'
  | 'notes'
  | 'customMealName'
  | 'recipe'
>;

/** The plan a copy is made from, with every meal of it. */
export interface SourcePlan {
  readonly plan: Pick<
    MealPlan,
    | 'description'
    | 'planType'
    | 'servings'
    | 'budget'
    | 'homeId'
    | 'startsOn'
    | 'endsOn'
  >;
  readonly meals: readonly SourceMeal[];
}

/** A new plan and its meals, each minted here: the meals name the plan. */
export interface DerivedPlan {
  readonly plan: NewMealPlan & { readonly id: string };
  readonly meals: ReadonlyArray<NewPlannedMeal & { readonly id: string }>;
  readonly skipped: ReadonlyArray<{
    readonly sourceId: string;
    readonly reason: 'meal-has-no-reference';
  }>;
}

export type DuplicateRefusal = 'duration-differs';

interface DuplicateOptions {
  newName: string;
  newStartDate: string;
  newEndDate: string;
  mintId?: () => string;
}

/**
 * Recreate a plan under new dates as the primitives it decomposes into.
 * Returns the refusal string when the server would refuse, rather than throwing.
 */
export function duplicatePlan(
  { plan: source, meals }: SourcePlan,
  options: DuplicateOptions,
): DerivedPlan | DuplicateRefusal {
  // Days are `LocalDate` keys: counted as calendar days, never as instants.
  const originalSpan = daysBetweenKeys(source.startsOn, source.endsOn);
  const newSpan = daysBetweenKeys(options.newStartDate, options.newEndDate);
  // The server refuses a range of a different length, so the same range that
  // fails online must fail here rather than queueing a write bound to fail.
  if (originalSpan !== newSpan) return 'duration-differs';

  const mint = options.mintId ?? generateEntityId;
  const shift = daysBetweenKeys(source.startsOn, options.newStartDate);
  const planId = mint();

  const plan = {
    id: planId,
    name: options.newName,
    startsOn: options.newStartDate,
    endsOn: options.newEndDate,
    planType: source.planType,
    servings: source.servings,
    ...(source.description != null && { description: source.description }),
    // The copy keeps the budget in the source's currency.
    ...(source.budget != null && { budget: source.budget }),
    ...(source.homeId != null && { homeId: source.homeId }),
  };

  const copies: Array<NewPlannedMeal & { id: string }> = [];
  const skipped: Array<DerivedPlan['skipped'][number]> = [];

  for (const meal of meals) {
    // The server's own copy maps only the recipe id, so a custom meal loses its
    // name and keeps a nameless row. The input cannot express that.
    const reference = mealReferenceOf(meal);
    if (!reference) {
      skipped.push({ sourceId: meal.id, reason: 'meal-has-no-reference' });
      continue;
    }

    copies.push({
      id: mint(),
      mealPlanId: planId,
      plannedOn: addDaysToKey(meal.plannedOn, shift),
      mealType: meal.mealType,
      meal: reference,
      ...(meal.servings != null && { servings: meal.servings }),
      ...(meal.notes != null && { notes: meal.notes }),
    });
  }

  return { plan, meals: copies, skipped };
}
