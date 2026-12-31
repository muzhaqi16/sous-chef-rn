import { useSavedRecipeList } from '#features/recipes/offline/recipeData';
import { sortedLabels } from '#features/recipes/utils/folders';

/** The tags on the person's saves, for suggestions and the Saved filter. */
export function useRecipeTags() {
  const saves = useSavedRecipeList();
  return { tags: sortedLabels((saves ?? []).flatMap(save => save.tags)) };
}
