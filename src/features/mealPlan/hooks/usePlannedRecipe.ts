import { skipToken, useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { rowFirst, useRecipeStandings } from '#entities/recipe/heldRecipes';
import type { RecipeRow } from '#entities/recipe/recipeRows.generated';
import {
  PlannedRecipe_RecipeFragmentDoc,
  PlannedRecipeDocument,
} from './usePlannedRecipe.generated';

/** A planned meal's recipe as its card shows it. */
export type PlannedRecipeCard = Pick<
  RecipeRow,
  'id' | 'name' | 'imageUrl' | 'servings' | 'totalTimeMinutes'
>;

const cardOf = ({
  id,
  name,
  imageUrl,
  servings,
  totalTimeMinutes,
}: RecipeRow): PlannedRecipeCard => ({
  id,
  name,
  imageUrl,
  servings,
  totalTimeMinutes,
});

/**
 * One planned meal's recipe card: the held row, else read online once and
 * from the cache after. `gone` once the viewer cannot read it, or the device
 * removed it; `notHeld` while the server cannot be reached and the device has
 * no card for it.
 */
export function usePlannedRecipe(recipeId: string | null): {
  card: PlannedRecipeCard | null;
  gone: boolean;
  notHeld: boolean;
} {
  const offline = useIsApiUnavailable();
  const standing = useRecipeStandings(recipeId ? [recipeId] : []).get(
    recipeId ?? '',
  );
  const { data, error } = useQuery(
    PlannedRecipeDocument,
    recipeId && !standing
      ? {
          variables: { id: recipeId },
          fetchPolicy: 'cache-first',
          refetchOn: false,
        }
      : skipToken,
  );
  useApolloErrorLogger(PlannedRecipeDocument, error);
  const [card = null] = usePlannedRecipes(recipeId ? [recipeId] : []);
  return {
    card,
    gone: standing === 'removed' || (!standing && !!data && !data.recipe),
    notHeld: !card && !standing && !data && offline,
  };
}

/**
 * The cards for these recipes, by position: the held row, else the cache's
 * copy; null where neither is, or the device removed the recipe.
 */
export function usePlannedRecipes(
  recipeIds: readonly string[],
): Array<PlannedRecipeCard | null> {
  const standings = useRecipeStandings(recipeIds);
  const cached = useFragmentList({
    fragment: PlannedRecipe_RecipeFragmentDoc,
    fragmentName: 'PlannedRecipe_recipe',
    from: recipeIds.map((id): { __typename: 'Recipe'; id: string } => ({
      __typename: 'Recipe',
      id,
    })),
  });
  return recipeIds.map((id, at) => {
    const standing = standings.get(id) ?? null;
    return (
      rowFirst<PlannedRecipeCard>(
        standing && standing !== 'removed'
          ? { row: cardOf(standing.row) }
          : standing,
        cached[at],
      ) ?? null
    );
  });
}
