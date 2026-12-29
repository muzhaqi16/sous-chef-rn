import { generateEntityId } from '#utils/generateEntityId';
import { mealReferenceOf } from '#features/mealPlan/utils/mealReference';
import type {
  MealTemplate,
  NewMealTemplate,
  NewTemplateMeal,
} from '#entities/mealPlan/domain/mealTemplate';
import type { SourceTemplateMeal } from './planFromTemplate';

/** The template being copied, with every meal of it. */
export interface SourceTemplate {
  readonly template: Pick<
    MealTemplate,
    | 'description'
    | 'templateCategory'
    | 'durationDays'
    | 'servings'
    | 'tags'
    | 'homeId'
  >;
  readonly meals: readonly SourceTemplateMeal[];
}

/** A new template and its meals, each minted here. */
export interface DerivedTemplate {
  readonly template: NewMealTemplate & {
    readonly id: string;
    readonly meals: readonly NewTemplateMeal[];
  };
  readonly skipped: ReadonlyArray<{
    readonly sourceId: string;
    readonly reason: 'meal-has-no-reference' | 'slot-taken';
  }>;
}

/**
 * Copy a template under a new name. Every row is minted fresh, so a replay
 * converges on this copy rather than making a third.
 */
export function duplicateTemplate(
  { template, meals }: SourceTemplate,
  options: { newName: string; mintId?: () => string },
): DerivedTemplate {
  const mint = options.mintId ?? generateEntityId;
  const skipped: Array<DerivedTemplate['skipped'][number]> = [];
  const copies: Array<NewTemplateMeal & { id: string }> = [];

  for (const meal of meals) {
    const reference = mealReferenceOf(meal);
    if (!reference) {
      skipped.push({ sourceId: meal.id, reason: 'meal-has-no-reference' });
      continue;
    }
    copies.push({
      id: mint(),
      dayOffset: meal.dayOffset,
      mealType: meal.mealType,
      meal: reference,
      ...(meal.servings != null && { servings: meal.servings }),
      ...(meal.notes != null && { notes: meal.notes }),
    });
  }

  return {
    template: {
      id: mint(),
      name: options.newName,
      meals: copies,
      templateCategory: template.templateCategory,
      durationDays: template.durationDays,
      servings: template.servings,
      tags: template.tags,
      ...(template.description != null && {
        description: template.description,
      }),
      ...(template.homeId != null && { homeId: template.homeId }),
    },
    skipped,
  };
}
