import { generateEntityId } from '#utils/generateEntityId';
import { firstNonBlank } from '#domain/firstNonBlank';
import { addDaysToKey } from '#domain/dateKey';
import { mealReferenceOf } from '#features/mealPlan/utils/mealReference';
import type {
  MealPlanType,
  NewPlannedMeal,
} from '#entities/mealPlan/domain/mealPlan';
import type {
  MealTemplate,
  TemplateMeal,
} from '#entities/mealPlan/domain/mealTemplate';
import type { Money } from '#domain/money';
import type { DerivedPlan } from './duplicatePlan';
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
  readonly startDate: string;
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
  const mint = options.mintId ?? generateEntityId;
  const planId = mint();
  // Inclusive, so a one-day template starts and ends on the same date.
  const span = Math.max(templateSpan(template.durationDays, meals), 1) - 1;

  const plan = {
    id: planId,
    name: firstNonBlank(options.name)?.trim() ?? template.name,
    startsOn: options.startDate,
    endsOn: addDaysToKey(options.startDate, span),
    planType: options.planType,
    // The server counts the template's use with the plan it was made into.
    templateId: template.id,
    servings: options.servings ?? template.servings,
    ...(template.description != null && {
      description: template.description,
    }),
    ...(options.budget != null && { budget: options.budget }),
    ...(options.dietaryProfileId != null && {
      dietaryProfileId: options.dietaryProfileId,
    }),
    ...(template.homeId != null && { homeId: template.homeId }),
  };

  const laid: Array<NewPlannedMeal & { id: string }> = [];
  const skipped: Array<DerivedPlan['skipped'][number]> = [];

  for (const meal of meals) {
    const reference = mealReferenceOf(meal);
    if (!reference) {
      skipped.push({ sourceId: meal.id, reason: 'meal-has-no-reference' });
      continue;
    }
    laid.push({
      id: mint(),
      mealPlanId: planId,
      plannedOn: addDaysToKey(options.startDate, meal.dayOffset),
      mealType: meal.mealType,
      meal: reference,
      ...(meal.servings != null && { servings: meal.servings }),
      ...(meal.notes != null && { notes: meal.notes }),
    });
  }

  return { plan, meals: laid, skipped };
}
