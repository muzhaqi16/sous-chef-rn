import { useState } from 'react';
import { errorService } from '#services/errorService';
import type { Recipe, SavedRecipe } from '#entities/recipe/domain/recipe';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { firstNonBlank } from '#domain/firstNonBlank';
import type { SaveToFavoritesOptions } from '#features/recipes/offline/localWrites';
import { useSaveRecipe } from '#features/recipes/offline/recipeData';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';

export interface UseRecipeFavoriteStateParams {
  /** The recipe as the screen shows it; absent until it is read. */
  recipe: Pick<Recipe, 'id'> | undefined;
  savedDetails: SavedRecipe | null;
}

export interface UseRecipeFavoriteStateResult {
  isSaved: boolean;
  saving: boolean;
  /** Resolves whether the save stands. */
  handleSaveRecipe: (
    folder?: string | null,
    tags?: string[],
    notes?: string,
  ) => Promise<boolean>;
}

/**
 * Whether the recipe is saved, read off `savedDetails`, and the save itself.
 * Every recipe the screen shows is the API's own, catalog ones included.
 */
export function useRecipeFavoriteState({
  recipe,
  savedDetails,
}: UseRecipeFavoriteStateParams): UseRecipeFavoriteStateResult {
  const { t } = useTranslation('recipes');
  const [saving, setSaving] = useState(false);
  const { save } = useSaveRecipe();

  const favorite = async (
    recipeId: string,
    saveOptions: SaveToFavoritesOptions,
  ): Promise<boolean> => {
    if (!(await save(recipeId, saveOptions))) return false;
    toastService.success(t('recipes.recipeSavedToCollection'));
    return true;
  };

  const handleSaveRecipe = async (
    folder?: string | null,
    tags?: string[],
    notes?: string,
  ): Promise<boolean> => {
    if (!recipe) return false;
    const options: SaveToFavoritesOptions = {
      folder,
      tags: tags && tags.length > 0 ? tags : undefined,
      notes: firstNonBlank(notes),
    };
    let stands = false;
    await executeWithLoadingState(
      async () => {
        stands = await favorite(recipe.id, options);
      },
      setSaving,
      err => errorService.reportError(err, { operation: 'saveRecipe' }),
    );
    return stands;
  };

  return {
    isSaved: !!savedDetails,
    saving,
    handleSaveRecipe,
  };
}
