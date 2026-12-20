import type { RecipeCard } from '#entities/recipe/domain/recipe';
import { useAuthoredRecipeList } from '#features/recipes/offline/recipeData';
import { useUserId } from '#store/useAppStore';
import { useSavedRecipes } from './useSavedRecipes';

/**
 * The recipes a person picks a meal from with no search: their saves, newest
 * first, then the ones they wrote and did not save.
 */
export function useYourRecipes() {
  const { saves, dataState, refetch } = useSavedRecipes();
  const { authored = [] } = useAuthoredRecipeList(useUserId() ?? null);

  // An unpublished recipe (`recipe: null`) can be neither planned nor opened.
  const saved = saves.flatMap(save => (save.recipe ? [save.recipe] : []));
  const savedIds = new Set(saved.map(recipe => recipe.id));
  const recipes: readonly RecipeCard[] = [
    ...saved,
    ...authored.filter(recipe => !savedIds.has(recipe.id)),
  ];
  return {
    recipes,
    // No saves is no empty list while the person has recipes of their own.
    dataState:
      dataState === 'empty' && recipes.length > 0 ? 'ready' : dataState,
    refetch,
  };
}
