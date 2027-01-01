import { useIsApiUnavailable } from '#store/useAppStore';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { useRecipeSummaries } from '#entities/recipe/recipeData';
import type { RecipeSummary } from '#entities/recipe/domain/recipe';

/**
 * The cards for these recipes, by position: null where nothing names the
 * recipe, or the device removed it.
 */
export function usePlannedRecipes(
  recipeIds: readonly string[],
): Array<RecipeSummary | null> {
  return useRecipeSummaries(recipeIds).map(({ recipe }) => recipe);
}

/** What the recipes these meals plan are called, by id; one nothing names is left out. */
export function usePlannedRecipeNames(
  meals: readonly PlannedMeal[],
): ReadonlyMap<string, string> {
  const cards = usePlannedRecipes(
    meals.flatMap(({ recipe }) => (recipe ? [recipe.id] : [])),
  );
  return new Map(cards.flatMap(card => (card ? [[card.id, card.name]] : [])));
}

/**
 * One planned meal's recipe card. `gone` once the device removed it;
 * `notHeld` while the server cannot be reached and nothing names it.
 */
export function usePlannedRecipe(recipeId: string | null): {
  card: RecipeSummary | null;
  gone: boolean;
  notHeld: boolean;
} {
  const offline = useIsApiUnavailable();
  const [planned] = useRecipeSummaries(recipeId ? [recipeId] : []);
  const card = planned?.recipe ?? null;
  const gone = planned?.gone ?? false;
  return { card, gone, notHeld: offline && card === null && !gone };
}
