import { skipToken, useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import {
  PlannedRecipe_RecipeFragmentDoc,
  PlannedRecipeDocument,
  type PlannedRecipe_RecipeFragment,
} from './usePlannedRecipe.generated';

export type PlannedRecipeCard = PlannedRecipe_RecipeFragment;

/**
 * One planned meal's recipe card, read online once and from the cache after.
 * `gone` once the server says the viewer cannot read it; `notHeld` while the
 * server cannot be reached and the device has no card for it.
 */
export function usePlannedRecipe(recipeId: string | null): {
  card: PlannedRecipeCard | null;
  gone: boolean;
  notHeld: boolean;
} {
  const offline = useIsApiUnavailable();
  const { data, error } = useQuery(
    PlannedRecipeDocument,
    recipeId
      ? {
          variables: { id: recipeId },
          fetchPolicy: 'cache-first',
          refetchOn: false,
        }
      : skipToken,
  );
  useApolloErrorLogger(PlannedRecipeDocument, error);
  const [held] = usePlannedRecipes(recipeId ? [recipeId] : []);
  const card = held ?? null;
  return {
    card,
    gone: !!data && !data.recipe,
    notHeld: !card && !data && offline,
  };
}

/** The cards held for these recipes, by position; null where none is held. */
export function usePlannedRecipes(
  recipeIds: readonly string[],
): Array<PlannedRecipeCard | null> {
  return useFragmentList({
    fragment: PlannedRecipe_RecipeFragmentDoc,
    fragmentName: 'PlannedRecipe_recipe',
    from: recipeIds.map((id): { __typename: 'Recipe'; id: string } => ({
      __typename: 'Recipe',
      id,
    })),
  });
}
