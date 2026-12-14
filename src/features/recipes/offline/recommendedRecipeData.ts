import { skipToken, useQuery } from '@apollo/client/react';
import type { RecipeSummary } from '#entities/recipe/domain/recipe';
import { rowFirst, useRecipeStanding } from '#entities/recipe/heldRecipes';
import type { RecommendedRecipeReading } from '#features/recipes/domain/discovery';
import { toRecipeSummary } from './recipeAnswers';
import { RecommendedRecipeDocument } from './recommendedRecipe.generated';

/**
 * A recipe a notification recommends, as it is now: the held row, else the
 * API's answer. `errorPolicy: 'none'` keeps a failed read's `null` out of the
 * cache, where an offline read would take it for a recipe that is gone.
 */
export function useRecommendedRecipeReading(
  id: string | undefined,
): RecommendedRecipeReading {
  const standing = useRecipeStanding(id ?? null);
  const { data, error } = useQuery(
    RecommendedRecipeDocument,
    id && standing === null
      ? { variables: { id }, errorPolicy: 'none', refetchOn: false }
      : skipToken,
  );
  const answered = standing === null ? data?.recipe : undefined;
  const recipe = rowFirst<RecipeSummary>(
    standing && standing !== 'removed'
      ? { row: toRecipeSummary(standing.row) }
      : standing,
    answered && toRecipeSummary(answered),
  );
  return {
    recipe: recipe ?? undefined,
    gone: standing === 'removed' || (answered === null && !error),
  };
}
