import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';

/**
 * Why a plan or template was made without a meal: it names nothing, another
 * meal holds its day and meal type, its recipe is gone, its recipe can't be
 * shared with the home, or it can't be planned there.
 */
export type LeftOutReason =
  | 'unnamed'
  | 'slotTaken'
  | 'recipeGone'
  | 'recipeNotShared'
  | 'refused';

/** A meal by what names it, whichever plan or template it is on. */
export type NamedMeal = Pick<
  PlannedMeal,
  'mealType' | 'recipe' | 'customMealName'
>;

/** A meal a plan or template was made without. */
export interface LeftOutMeal {
  readonly meal: NamedMeal;
  readonly reason: LeftOutReason;
}
