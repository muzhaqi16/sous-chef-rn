import type { Recipe } from '#entities/recipe/domain/recipe';
import { useAuthoredRecipeList } from '#features/recipes/offline/recipeData';
import { useDataState } from '#hooks/app/useDataState';
import { useLocalSearch } from '#hooks/search/useLocalSearch';
import { useUserId, useIsApiUnavailable } from '#store/useAppStore';
import {
  heldReadLoading,
  readFeedAgain,
  useFeedStalled,
} from '#hooks/data/feedState';
import { usePantryVerdicts } from './usePantryVerdicts';

const NO_RECIPES: readonly Recipe[] = [];

/**
 * The recipes the person wrote, from the device, narrowed by a search; until it
 * holds every recipe they reach (`complete`) it lists the ones it holds.
 */
export function useRecipeManagement(searchQuery: string) {
  const viewerId = useUserId() ?? null;
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const { authored, whole } = useAuthoredRecipeList(viewerId);
  const held = authored ?? NO_RECIPES;
  const recipes = useLocalSearch(held, searchQuery, ['name', 'description']);
  const { verdictOn, readAgain } = usePantryVerdicts('own', held);
  // The person wrote none: a search matching nothing is not this.
  const isEmpty = held.length === 0;
  return {
    recipes,
    verdictOn,
    isEmpty,
    complete: whole,
    offline,
    dataState: useDataState({
      // Not every recipe the person reaches is held yet, and the server can be asked.
      loading:
        !!viewerId && heldReadLoading({ held: !!whole, offline, stalled }),
      // What the device holds is shown; none is an answer only once it holds them all.
      hasResult: whole || held.length > 0,
      // Signed out: nothing is asked, so nothing failed.
      skipped: !viewerId,
      isEmpty,
    }),
    refetch: () => {
      readAgain();
      return readFeedAgain();
    },
  };
}
