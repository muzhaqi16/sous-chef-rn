import { noteTipFact } from '#hooks/settings/useFeatureHint';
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
  /** After a save lands, applied or queued. */
  onSaved: () => void;
}

export interface UseRecipeFavoriteStateResult {
  isSaved: boolean;
  saving: boolean;
  handleSaveRecipe: (
    folder?: string | null,
    tags?: string[],
    notes?: string,
  ) => void;
}

/**
 * Whether the recipe is saved, read off `savedDetails`, and the save itself.
 * Every recipe the screen shows is the API's own, catalog ones included.
 */
export function useRecipeFavoriteState({
  recipe,
  savedDetails,
  onSaved,
}: UseRecipeFavoriteStateParams): UseRecipeFavoriteStateResult {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const { save } = useSaveRecipe();

  const favorite = async (
    recipeId: string,
    saveOptions: SaveToFavoritesOptions,
  ): Promise<void> => {
    if (!(await save(recipeId, saveOptions))) return;
    noteTipFact('recipeSaved');
    toastService.success(t('recipes.recipeSavedToCollection'));
    onSaved();
  };

  const handleSaveRecipe = (
    folder?: string | null,
    tags?: string[],
    notes?: string,
  ) => {
    if (!recipe) return;
    const options: SaveToFavoritesOptions = {
      folder: folder ?? undefined,
      tags: tags && tags.length > 0 ? tags : undefined,
      notes: firstNonBlank(notes),
    };
    void executeWithLoadingState(
      () => favorite(recipe.id, options),
      setSaving,
      err => errorService.reportError(err, { operation: 'saveRecipe' }),
    );
  };

  return {
    isSaved: !!savedDetails,
    saving,
    handleSaveRecipe,
  };
}
