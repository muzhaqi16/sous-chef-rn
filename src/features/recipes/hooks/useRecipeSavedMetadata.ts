import { useState } from 'react';
import { useTranslation } from '#i18n';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import {
  updateFavoriteRecipeWrite,
  type SavedFields,
} from '#features/recipes/offline/localWrites';
import { useUnfavoriteRecipe } from '#features/recipes/hooks/useUnfavoriteRecipe';
import { toastService } from '#services/toastService';
import { executeWithLoadingState } from '#utils/finallyHelpers';

interface UseRecipeSavedMetadataOptions {
  recipeId: string | undefined;
}

export function useRecipeSavedMetadata({
  recipeId,
}: UseRecipeSavedMetadataOptions) {
  const { t } = useTranslation('recipes');
  const { unfavoriteRecipe } = useUnfavoriteRecipe();
  const [updatingFolderTags, setUpdatingFolderTags] = useState(false);

  const updateFavoriteRecipe = useLocalWrite(updateFavoriteRecipeWrite, {
    fallback: t('recipes.updateRecipeFailed'),
    present: 'toast',
  });

  /**
   * One local-first write for all four metadata edits: they differ only in
   * which field they set, and every one is an absolute write on the save keyed
   * by its recipe — so a replay lands the same state twice.
   */
  const applyMetadataUpdate = async (fields: SavedFields): Promise<boolean> => {
    // Every caller returns early without a recipe; this keeps the id typed.
    if (!recipeId) return false;
    const settled = await updateFavoriteRecipe.send(
      { input: { recipeId, ...fields } },
      { fields },
    );
    return settled.status !== 'failed';
  };

  const handleUpdateFolder = (folder: string | null): Promise<void> => {
    if (!recipeId) return Promise.resolve();

    return executeWithLoadingState(async () => {
      // `folder` as given, NOT `folder ?? undefined`: serializing drops an
      // undefined value, and an absent key means "leave unchanged", so a
      // cleared folder would snap back.
      const persisted = await applyMetadataUpdate({ folder });
      if (!persisted) return;
      toastService.success(
        folder
          ? t('recipes.movedToFolder', { folder })
          : t('recipes.removedFromFolder'),
      );
    }, setUpdatingFolderTags);
  };

  const handleUpdateTags = (tags: string[]): Promise<void> => {
    if (!recipeId) return Promise.resolve();

    return executeWithLoadingState(async () => {
      const persisted = await applyMetadataUpdate({ tags });
      if (!persisted) return;
      toastService.success(t('recipes.tagsUpdated'));
    }, setUpdatingFolderTags);
  };

  const handleUpdateNotes = (notes: string): Promise<void> => {
    if (!recipeId) return Promise.resolve();

    return executeWithLoadingState(async () => {
      // Same as the folder above: emptied notes must travel as an explicit
      // value, or the server keeps the old text.
      const persisted = await applyMetadataUpdate({ notes: notes || null });
      if (!persisted) return;
      toastService.success(t('recipes.notesUpdated'));
    }, setUpdatingFolderTags);
  };

  const handleUpdateRating = (rating: number | null): Promise<void> => {
    if (!recipeId) return Promise.resolve();

    return executeWithLoadingState(async () => {
      const persisted = await applyMetadataUpdate({ personalRating: rating });
      if (!persisted) return;
      toastService.success(
        rating
          ? t('recipes.ratedValue', { rating })
          : t('recipes.ratingRemoved'),
      );
    }, setUpdatingFolderTags);
  };

  const handleUnfavoriteRecipe = (): Promise<void> => {
    // A catalog recipe still being opened has no id yet.
    const targetRecipeId = recipeId;

    if (!targetRecipeId) {
      toastService.error(t('recipes.cannotRemoveNoId'));
      return Promise.resolve();
    }

    return executeWithLoadingState(async () => {
      const kept = await unfavoriteRecipe(targetRecipeId, {
        fallback: t('recipes.removeFromSavedFailed'),
        present: 'toast',
      });
      if (!kept) return;

      toastService.success(t('recipes.recipeRemovedFromSaved'));
    }, setUpdatingFolderTags);
  };

  return {
    updatingFolderTags,
    handleUpdateFolder,
    handleUpdateTags,
    handleUpdateNotes,
    handleUpdateRating,
    handleUnfavoriteRecipe,
  };
}
