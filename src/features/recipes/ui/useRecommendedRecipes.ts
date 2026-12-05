import { skipToken, useQuery } from '@apollo/client/react';
import { rowFirst, useRecipeStanding } from '#entities/recipe/heldRecipes';
import type { RecipeRow } from '#entities/recipe/recipeRows.generated';
import { RecommendedRecipeDocument } from './useRecommendedRecipes.generated';

/** The API recommends at most three (`RECOMMENDATIONS_SHOWN` in its summaries). */
export const RECOMMENDED_RECIPES_SHOWN = 3;

/** A recommended recipe as its card shows it. */
export type RecommendedRecipe = Pick<
  RecipeRow,
  'id' | 'name' | 'imageUrl' | 'servings' | 'totalTimeMinutes'
>;

export interface RecommendedRecipeReading {
  /** As it is now; undefined until read, or when the read failed. */
  recipe: RecommendedRecipe | undefined;
  /** Deleted or unpublished since, or removed on this device. */
  gone: boolean;
}

// `errorPolicy: 'none'` keeps a failed read's `null` out of the cache, where an
// offline read would take it for a recipe that is gone. Each recipe is its own
// read, so its error is its own.
const useReading = (id: string | undefined): RecommendedRecipeReading => {
  const standing = useRecipeStanding(id ?? null);
  const { data, error } = useQuery(
    RecommendedRecipeDocument,
    id && standing === null
      ? { variables: { id }, errorPolicy: 'none', refetchOn: false }
      : skipToken,
  );
  const answered = standing === null ? data?.recipe : undefined;
  const recipe = rowFirst<RecommendedRecipe>(standing, answered);
  return {
    recipe: recipe ?? undefined,
    gone: standing === 'removed' || (answered === null && !error),
  };
};

/** The recipes a notification recommends, as they are now, in its order. */
export function useRecommendedRecipes(
  ids: readonly string[],
): RecommendedRecipeReading[] {
  const [first, second, third] = ids;
  const readings = [useReading(first), useReading(second), useReading(third)];
  return readings.slice(0, Math.min(ids.length, RECOMMENDED_RECIPES_SHOWN));
}
