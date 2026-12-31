import { generateEntityId } from '#utils/generateEntityId';
import { addDaysToKey, daysBetweenKeys } from '#domain/dateKey';
import { sameLengthFrom } from '#features/mealPlan/domain/planSpan';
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

interface DuplicateOptions {
  newName: string;
  /** The copy's first day, as a `LocalDate` key; it lasts as long as its source. */
  newStartDate: string;
  mintId?: () => string;
}

/** Recreates a plan from another first day, as the primitives it decomposes into. */
export function duplicatePlan(
  { plan: source, meals }: SourcePlan,
  options: DuplicateOptions,
): DerivedPlan {
  const mint = options.mintId ?? generateEntityId;
  // Days are `LocalDate` keys: counted as calendar days, never as instants.
  const shift = daysBetweenKeys(source.startsOn, options.newStartDate);
  const planId = mint();

  const plan = {
    id: planId,
    name: options.newName,
    ...sameLengthFrom(source, options.newStartDate),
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
