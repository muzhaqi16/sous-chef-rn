import type { RecipeCard } from '#entities/recipe/domain/recipe';
import {
  useAuthoredRecipeList,
  useSavedRecipeList,
} from '#features/recipes/offline/recipeData';
import { useDataState } from '#hooks/app/useDataState';
import {
  heldReadLoading,
  readFeedAgain,
  useFeedStalled,
} from '#hooks/data/feedState';
import { useIsApiUnavailable, useUserId } from '#store/useAppStore';

/**
 * The recipes a person picks a meal from with no search: their saves, newest
 * first, then the ones they wrote and did not save. There are none only once
 * the device holds both and both are empty.
 */
export function useYourRecipes() {
  const viewerId = useUserId() ?? null;
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const saves = useSavedRecipeList();
  const { authored = [], whole } = useAuthoredRecipeList(viewerId);

  // An unpublished recipe (`recipe: null`) can be neither planned nor opened.
  const saved = (saves ?? []).flatMap(save =>
    save.recipe ? [save.recipe] : [],
  );
  const savedIds = new Set(saved.map(recipe => recipe.id));
  const recipes: readonly RecipeCard[] = [
    ...saved,
    ...authored.filter(recipe => !savedIds.has(recipe.id)),
  ];
  const held = saves !== undefined && whole;
  return {
    recipes,
    dataState: useDataState({
      loading: !!viewerId && heldReadLoading({ held, offline, stalled }),
      hasResult: held || recipes.length > 0,
      // Signed out: nothing is asked, so nothing failed.
      skipped: !viewerId,
      isEmpty: recipes.length === 0,
    }),
    refetch: readFeedAgain,
  };
}
