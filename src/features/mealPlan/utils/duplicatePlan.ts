import { generateEntityId } from '#utils/generateEntityId';
import { addDaysToKey, daysBetweenKeys } from '#domain/dateKey';
import type { LeftOutMeal } from '#features/mealPlan/domain/leftOutMeal';
import { sameLengthFrom } from '#features/mealPlan/domain/planSpan';
import { copiedMealId } from '#features/mealPlan/utils/copiedMealId';
import { restatedMeal } from '#features/mealPlan/utils/mealReference';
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
  | 'calories'
  | 'notes'
  | 'customMealName'
  | 'recipe'
>;

/** The plan a copy is made from, with every meal of it. */
export interface SourcePlan {
  readonly plan: Pick<
    MealPlan,
    | 'id'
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

/** The plan or template a new plan's meals are copied from. */
export type MealSource =
  | { readonly mealPlanId: string }
  | { readonly templateId: string };

/** A meal of a copy, as the server makes it: under its id, with its nutrition. */
export interface CopiedMeal extends NewPlannedMeal {
  readonly id: string;
  readonly calories?: number;
}

/**
 * A new plan with the meals of `source`. The server is sent the source alone
 * and copies its meals; these show meanwhile.
 */
export interface DerivedPlan {
  readonly plan: NewMealPlan & { readonly id: string };
  readonly source: MealSource;
  readonly meals: readonly CopiedMeal[];
  readonly leftOut: readonly LeftOutMeal[];
}

interface DuplicateOptions {
  newName: string;
  /** The copy's first day, as a `LocalDate` key; it lasts as long as its source. */
  newStartDate: string;
  mintId?: () => string;
}

/** A plan recreated from another first day. */
export function duplicatePlan(
  { plan: source, meals }: SourcePlan,
  options: DuplicateOptions,
): DerivedPlan {
  // Days are `LocalDate` keys: counted as calendar days, never as instants.
  const shift = daysBetweenKeys(source.startsOn, options.newStartDate);
  const planId = (options.mintId ?? generateEntityId)();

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

  const copies: CopiedMeal[] = [];
  const leftOut: LeftOutMeal[] = [];

  for (const meal of meals) {
    const restated = restatedMeal(meal);
    if (!restated) {
      leftOut.push({ meal, reason: 'unnamed' });
      continue;
    }

    copies.push({
      id: copiedMealId(planId, meal.id),
      mealPlanId: planId,
      plannedOn: addDaysToKey(meal.plannedOn, shift),
      ...restated,
      ...(meal.calories != null && { calories: meal.calories }),
    });
  }

  return { plan, source: { mealPlanId: source.id }, meals: copies, leftOut };
}
