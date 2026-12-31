import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import type { MatchVerdict } from '#features/recipes/domain/pantryMatch';
import {
  useRecipeMatches,
  type ListedRecipe,
  type RecipeLibrary,
} from '#features/recipes/offline/recipeMatches';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';

/**
 * What the selected pantry covers of each of the person's recipes, for the
 * lists that show them. `recipes` is the whole library, as `useRecipeMatches`
 * takes it; null servings judge each at its own.
 */
export function usePantryVerdicts(
  library: RecipeLibrary,
  recipes: readonly ListedRecipe[],
  servings: number | null = null,
) {
  const enabled = useFeatureFlag('savedRecipeMatching');
  const { pantry } = useCurrentPantry();
  const offered = enabled && pantry !== null && recipes.length > 0;
  const { active, matches, reading, failed, readAgain } = useRecipeMatches(
    library,
    offered ? { pantryId: pantry.id, servings } : null,
    recipes,
  );
  const answered = active && !reading && !failed;

  return {
    /** There is a pantry to judge by, and something to judge. */
    offered,
    pantryName: pantry?.name ?? '',
    /** What a recipe's card says of the pantry; undefined until answered. */
    verdictOn: (recipeId: string): MatchVerdict | undefined => {
      const match = matches.get(recipeId);
      return match === undefined && answered ? 'leftOut' : match;
    },
    /** Every recipe has been judged. */
    answered,
    reading,
    failed,
    readAgain,
  };
}
