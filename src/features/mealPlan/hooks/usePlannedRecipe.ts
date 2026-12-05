import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { rowFirst, useRecipeStandings } from '#entities/recipe/heldRecipes';
import { UseRecipeTextSearch_PickedRecipeFragmentDoc } from '#features/recipes/hooks/useRecipeTextSearch.generated';
import type { RecipeRow } from '#entities/recipe/recipeRows.generated';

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
 * The cards for these recipes, by position. A recipe a held plan or template
 * names is in its planner's reach, so its row wins; before the feed reads it,
 * the copy a pick or an online read left in the cache names it. Null where
 * neither is, or the device removed the recipe.
 */
export function usePlannedRecipes(
  recipeIds: readonly string[],
): Array<PlannedRecipeCard | null> {
  const standings = useRecipeStandings(recipeIds);
  const cached = useFragmentList({
    fragment: UseRecipeTextSearch_PickedRecipeFragmentDoc,
    fragmentName: 'useRecipeTextSearch_pickedRecipe',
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

/**
 * One planned meal's recipe card. `gone` once the device removed it;
 * `notHeld` while the server cannot be reached and nothing names it.
 */
export function usePlannedRecipe(recipeId: string | null): {
  card: PlannedRecipeCard | null;
  gone: boolean;
  notHeld: boolean;
} {
  const offline = useIsApiUnavailable();
  const ids = recipeId ? [recipeId] : [];
  const standings = useRecipeStandings(ids);
  const [card = null] = usePlannedRecipes(ids);
  const gone = recipeId ? standings.get(recipeId) === 'removed' : false;
  return { card, gone, notHeld: offline && card === null && !gone };
}
