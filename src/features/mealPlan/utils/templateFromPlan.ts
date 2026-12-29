import { generateEntityId } from '#utils/generateEntityId';
import { daysBetweenKeys } from '#domain/dateKey';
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
  readonly plan: Pick<MealPlan, 'servings' | 'homeId' | 'startsOn' | 'endsOn'>;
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
 * template's a day offset from its start. A template holds one meal per day and
 * meal type, where a plan can hold two snacks: the first is kept.
 */
export function templateFromPlan(
  { plan, meals }: PlanToTemplate,
  options: TemplateCut & { mintId?: () => string },
): DerivedTemplate {
  const mint = options.mintId ?? generateEntityId;
  const skipped: Array<DerivedTemplate['skipped'][number]> = [];
  const cut: Array<NewTemplateMeal & { id: string }> = [];
  const taken = new Set<string>();

  for (const meal of meals) {
    const reference = mealReferenceOf(meal);
    if (!reference) {
      skipped.push({ sourceId: meal.id, reason: 'meal-has-no-reference' });
      continue;
    }
    const slot = `${meal.plannedOn}:${meal.mealType}`;
    if (taken.has(slot)) {
      skipped.push({ sourceId: meal.id, reason: 'slot-taken' });
      continue;
    }
    taken.add(slot);
    cut.push({
      id: mint(),
      dayOffset: daysBetweenKeys(plan.startsOn, meal.plannedOn),
      mealType: meal.mealType,
      meal: reference,
      ...(meal.servings != null && { servings: meal.servings }),
      ...(meal.notes != null && { notes: meal.notes }),
    });
  }

  // The span the plan actually covers, counted inclusively: a Monday-to-Sunday
  // plan is seven days, not the six its endpoints differ by.
  const durationDays = daysBetweenKeys(plan.startsOn, plan.endsOn) + 1;

  return {
    template: {
      id: mint(),
      name: options.name,
      durationDays,
      meals: cut,
      servings: plan.servings,
      ...(options.description != null && { description: options.description }),
      ...(options.category != null && { templateCategory: options.category }),
      ...(options.tags != null && { tags: options.tags }),
      ...(plan.homeId != null && { homeId: plan.homeId }),
    },
    skipped,
  };
}
