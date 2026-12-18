import type { PlacedMeal } from '#entities/mealPlan/domain/mealPlan';
import { dishLinesNow } from '#entities/recipe/recipeData';
import { mainKindIdOf } from '#features/mealPlan/domain/mainIngredient';
import type { FilledNight } from '#features/mealPlan/domain/planDinners';

/** A recipe's meat or fish, as the device holds it now; null with none held. */
export const mainKindIdNow = (recipeId: string): string | null =>
  mainKindIdOf(dishLinesNow(recipeId));

/** Dinners already on a plan, as the nights around them weigh them. */
export const filledNightsNow = (
  dinners: readonly Pick<PlacedMeal, 'plannedOn' | 'recipe'>[],
): readonly FilledNight[] =>
  dinners.map(({ plannedOn, recipe }) => ({
    day: plannedOn,
    recipeId: recipe?.id ?? null,
    mainKindId: recipe && mainKindIdNow(recipe.id),
  }));
