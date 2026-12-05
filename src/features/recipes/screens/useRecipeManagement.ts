import { feedEngine } from '#apollo/feed/feedEngine';
import { useAuthoredRecipes } from '#entities/recipe/heldRecipes';
import type { RecipeRow } from '#entities/recipe/recipeRows.generated';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useLocalSearch } from '#hooks/search/useLocalSearch';
import { useUserId } from '#store/useAppStore';

const NO_RECIPES: RecipeRow[] = [];

/** The recipes the person wrote, from the device, narrowed by a search. */
export function useRecipeManagement(searchQuery: string) {
  const viewerId = useUserId() ?? null;
  const offline = useIsApiUnavailable();
  const authored = useAuthoredRecipes(viewerId);
  const held = authored ?? NO_RECIPES;
  const recipes = useLocalSearch(held, searchQuery, ['name', 'description']);
  return {
    recipes,
    /** The person wrote none: a search matching nothing is not this. */
    isEmpty: held.length === 0,
    /** Not every recipe the person reaches is held yet, and the server can be asked. */
    loading: !!viewerId && authored === undefined && !offline,
    /** Every recipe the person reaches is held: none is an answer. */
    hasResult: authored !== undefined,
    /** Signed out: nothing is asked, so nothing failed. */
    skipped: !viewerId,
    refetch: async () => {
      feedEngine.catchUp();
    },
  };
}
