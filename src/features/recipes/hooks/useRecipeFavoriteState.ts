import { noteTipFact } from '#hooks/settings/useFeatureHint';
import { useState } from 'react';
import { errorService } from '#services/errorService';
import type { RecipeSavedDetails } from '#features/recipes/hooks/useRecipeRows';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { firstNonBlank } from '#utils/firstNonBlank';
import { generateEntityId } from '#utils/generateEntityId';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { RecipeFields } from '#entities/recipe/recipeRows.generated';
import { savedCardOf } from '#entities/recipe/savedRecipeCard';
import {
  addRecipeToFavoritesWrite,
  type AddFavoriteInputs,
  type SaveToFavoritesOptions,
} from '#features/recipes/offline/localWrites';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';

export interface UseRecipeFavoriteStateParams {
  /** The recipe as the screen shows it; absent until it is read. */
  recipe: RecipeFields | undefined;
  savedDetails: RecipeSavedDetails;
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

  const favoriteRecipe = useLocalWrite(addRecipeToFavoritesWrite, {
    fallback: t('recipes.saveRecipeFailed'),
    // Saving a recipe reports its outcome as a toast.
    present: 'toast',
  });

  const favorite = async (
    target: RecipeFields,
    saveOptions: SaveToFavoritesOptions,
  ): Promise<void> => {
    // The SavedRecipe's permanent id is minted here, so an online create and a
    // queued replay converge on one row.
    const savedRecipeId = generateEntityId();
    const inputs: AddFavoriteInputs = {
      options: saveOptions,
      card: savedCardOf(target),
      now: new Date().toISOString(),
    };

    const settled = await favoriteRecipe.send(
      {
        input: {
          id: savedRecipeId,
          recipeId: target.id,
          folder: saveOptions.folder,
          tags: saveOptions.tags,
          notes: saveOptions.notes,
        },
      },
      inputs,
    );

    if (settled.failure) return;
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
      () => favorite(recipe, options),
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
