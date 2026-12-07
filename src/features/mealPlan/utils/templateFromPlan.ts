import { generateEntityId } from '#utils/generateEntityId';
import { daysBetweenKeys } from '#utils/dateUtils';
import { mealReferenceOf } from '#features/mealPlan/utils/mealReference';
import type {
  MealPlan,
  TemplateCategory,
} from '#entities/mealPlan/domain/mealPlan';
import type { NewTemplateMeal } from '#entities/mealPlan/domain/mealTemplate';
import type { SourceMeal } from './duplicatePlan';
import type { DerivedTemplate } from './duplicateTemplate';

/** The plan a template is cut from, with every meal of it. */
export interface PlanToTemplate {
  readonly plan: Pick<
    MealPlan,
    'servings' | 'homeId' | 'startDate' | 'endDate'
  >;
  readonly meals: readonly SourceMeal[];
}

/** What a template cut from a plan states beside it. */
export interface TemplateCut {
  readonly name: string;
  readonly description?: string | null;
  readonly category?: TemplateCategory | null;
  readonly tags?: readonly string[] | null;
}

/**
 * Cut a reusable template from a plan. A plan's meals carry absolute dates and a
 * template's carry a day offset from its start, which is the whole conversion.
 */
export function templateFromPlan(
  { plan, meals }: PlanToTemplate,
  options: TemplateCut & { mintId?: () => string },
): DerivedTemplate {
  const mint = options.mintId ?? generateEntityId;
  const skipped: Array<DerivedTemplate['skipped'][number]> = [];
  const cut: Array<NewTemplateMeal & { id: string }> = [];

  for (const meal of meals) {
    const reference = mealReferenceOf(meal);
    if (!reference) {
      skipped.push({ sourceId: meal.id, reason: 'meal-has-no-reference' });
      continue;
    }
    cut.push({
      id: mint(),
      dayOffset: daysBetweenKeys(plan.startDate, meal.date),
      mealType: meal.mealType,
      meal: reference,
      ...(meal.servings != null && { servings: meal.servings }),
      ...(meal.notes != null && { notes: meal.notes }),
    });
  }

  // The span the plan actually covers, counted inclusively: a Monday-to-Sunday
  // plan is seven days, not the six its endpoints differ by.
  const durationDays = daysBetweenKeys(plan.startDate, plan.endDate) + 1;

  return {
    template: {
      id: mint(),
      name: options.name,
      durationDays,
      meals: cut,
      servings: plan.servings,
      ...(options.description != null && { description: options.description }),
      ...(options.category != null && { category: options.category }),
      ...(options.tags != null && { tags: options.tags }),
      ...(plan.homeId != null && { homeId: plan.homeId }),
    },
    skipped,
  };
}
