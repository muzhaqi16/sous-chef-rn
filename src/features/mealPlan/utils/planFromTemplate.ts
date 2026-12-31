import { generateEntityId } from '#utils/generateEntityId';
import { firstNonBlank } from '#domain/firstNonBlank';
import { addDaysToKey } from '#domain/dateKey';
import type { LeftOutMeal } from '#features/mealPlan/domain/leftOutMeal';
import { copiedMealId } from '#features/mealPlan/utils/copiedMealId';
import { restatedMeal } from '#features/mealPlan/utils/mealReference';
import type { MealPlanType } from '#entities/mealPlan/domain/mealPlan';
import type {
  MealTemplate,
  TemplateMeal,
} from '#entities/mealPlan/domain/mealTemplate';
import type { Money } from '#domain/money';
import type { CopiedMeal, DerivedPlan } from './duplicatePlan';
import { templateSpan } from './templateSpan';

/** A meal as a plan laid from its template, or the template's copy, reads it. */
export type SourceTemplateMeal = Pick<
  TemplateMeal,
  | 'id'
  | 'dayOffset'
  | 'mealType'
  | 'servings'
  | 'notes'
  | 'customMealName'
  | 'recipe'
>;

/** The template a plan is laid from, with every meal of it. */
export interface TemplateToPlan {
  readonly template: Pick<
    MealTemplate,
    'id' | 'name' | 'description' | 'durationDays' | 'servings' | 'homeId'
  >;
  readonly meals: readonly SourceTemplateMeal[];
}

/** What a plan laid from a template states beside it. */
export interface PlanLaying {
  /** The plan's first day, as a `LocalDate` key. */
  readonly startsOn: string;
  readonly name?: string | null;
  readonly servings?: number | null;
  readonly budget?: Money | null;
  readonly dietaryProfileId?: string | null;
}

interface Options extends PlanLaying {
  planType: MealPlanType;
  mintId?: () => string;
}

/**
 * Lay a template's meals onto real dates. A template's day offset plus the
 * chosen start is the whole conversion; the plan ends on its last covered day.
 */
export function planFromTemplate(
  { template, meals }: TemplateToPlan,
  options: Options,
): DerivedPlan {
  const planId = (options.mintId ?? generateEntityId)();
  const servings = options.servings ?? template.servings;
  // Inclusive, so a one-day template starts and ends on the same date.
  const span = Math.max(templateSpan(template.durationDays, meals), 1) - 1;

  const plan = {
    id: planId,
    name: firstNonBlank(options.name)?.trim() ?? template.name,
    startsOn: options.startsOn,
    endsOn: addDaysToKey(options.startsOn, span),
    planType: options.planType,
    servings,
    ...(template.description != null && {
      description: template.description,
    }),
    ...(options.budget != null && { budget: options.budget }),
    ...(options.dietaryProfileId != null && {
      dietaryProfileId: options.dietaryProfileId,
    }),
    ...(template.homeId != null && { homeId: template.homeId }),
  };

  const laid: CopiedMeal[] = [];
  const leftOut: LeftOutMeal[] = [];

  for (const meal of meals) {
    const restated = restatedMeal(meal);
    if (!restated) {
      leftOut.push({ meal, reason: 'unnamed' });
      continue;
    }
    laid.push({
      id: copiedMealId(planId, meal.id),
      mealPlanId: planId,
      plannedOn: addDaysToKey(options.startsOn, meal.dayOffset),
      // A template's meal that states no servings takes the plan's.
      servings,
      ...restated,
    });
  }

  return { plan, source: { templateId: template.id }, meals: laid, leftOut };
}
