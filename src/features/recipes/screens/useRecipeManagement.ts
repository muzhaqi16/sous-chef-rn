import { feedEngine } from '#apollo/feed/feedEngine';
import type { Recipe } from '#entities/recipe/domain/recipe';
import { useAuthoredRecipeList } from '#features/recipes/offline/recipeData';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useDataState } from '#hooks/data/useDataState';
import { useLocalSearch } from '#hooks/search/useLocalSearch';
import { useUserId } from '#store/useAppStore';

const NO_RECIPES: readonly Recipe[] = [];

/** The recipes the person wrote, from the device, narrowed by a search. */
export function useRecipeManagement(searchQuery: string) {
  const viewerId = useUserId() ?? null;
  const offline = useIsApiUnavailable();
  const authored = useAuthoredRecipeList(viewerId);
  const held = authored ?? NO_RECIPES;
  const recipes = useLocalSearch(held, searchQuery, ['name', 'description']);
  // The person wrote none: a search matching nothing is not this.
  const isEmpty = held.length === 0;
  return {
    recipes,
    isEmpty,
    dataState: useDataState({
      // Not every recipe the person reaches is held yet, and the server can be asked.
      loading: !!viewerId && authored === undefined && !offline,
      // Every recipe the person reaches is held: none is an answer.
      hasResult: authored !== undefined,
      // Signed out: nothing is asked, so nothing failed.
      skipped: !viewerId,
      isEmpty,
    }),
    refetch: async () => {
      feedEngine.catchUp();
    },
  };
}
