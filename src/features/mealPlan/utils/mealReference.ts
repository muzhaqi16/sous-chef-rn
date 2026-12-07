import type { MealReference } from '#entities/mealPlan/domain/mealPlan';

export interface MealNaming {
  readonly customMealName: string | null;
  readonly recipe: { readonly id: string } | null;
}

/**
 * A meal is sent naming a recipe or itself, so a meal naming neither has
 * nothing to send. Every derived copy reports such a row as skipped rather
 * than inventing a name for it.
 */
export function mealReferenceOf(meal: MealNaming): MealReference | null {
  if (meal.recipe?.id) return { recipeId: meal.recipe.id };
  if (meal.customMealName) return { customMealName: meal.customMealName };
  return null;
}
