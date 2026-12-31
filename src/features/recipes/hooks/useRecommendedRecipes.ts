import type { RecommendedRecipeReading } from '#features/recipes/domain/discovery';
import { useRecommendedRecipeReading } from '#features/recipes/offline/recommendedRecipeData';

/** The API recommends at most three (`RECOMMENDATIONS_SHOWN` in its summaries). */
export const RECOMMENDED_RECIPES_SHOWN = 3;

/** The recipes a notification recommends, as they are now, in its order. */
export function useRecommendedRecipes(
  ids: readonly string[],
): RecommendedRecipeReading[] {
  const [first, second, third] = ids;
  // Each recipe is its own read, so its error is its own.
  const readings = [
    useRecommendedRecipeReading(first),
    useRecommendedRecipeReading(second),
    useRecommendedRecipeReading(third),
  ];
  return readings.slice(0, Math.min(ids.length, RECOMMENDED_RECIPES_SHOWN));
}
