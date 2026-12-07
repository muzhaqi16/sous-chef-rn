import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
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
