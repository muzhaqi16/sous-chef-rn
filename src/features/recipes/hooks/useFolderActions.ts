import { useState } from 'react';
import { useTranslation } from '#i18n';
import type { MoveFolderInputs } from '#features/recipes/offline/localWrites';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { FolderAction } from '#features/recipes/utils/folders';
import { toastService } from '#services/toastService';
import { deleteRecipeFolderWrite } from '#features/recipes/offline/localWrites';

/**
 * Rename and delete both go through `deleteRecipeFolder`: without `moveTo` its
 * recipes become unfoldered, with it they move to the new folder.
 */
export function useFolderActions() {
  const { t } = useTranslation('recipes');
  const [running, setRunning] = useState<FolderAction | null>(null);

  const moveFolder = useLocalWrite(deleteRecipeFolderWrite, {
    fallback: t('recipes.deleteFolderFailed'),
    present: 'toast',
  });

  // Busy from the tap: a move waits behind an earlier save's write before it
  // sends, and `moveFolder.sending` is false while it waits.
  const sendMove = async (inputs: MoveFolderInputs, fallback: string) => {
    setRunning(inputs.moveTo === null ? 'delete' : 'rename');
    const settled = await moveFolder.send(
      {
        input: inputs.moveTo
          ? { folder: inputs.folder, moveTo: inputs.moveTo }
          : { folder: inputs.folder },
      },
      inputs,
      { settle: { fallback } },
    );
    setRunning(null);
    return settled;
  };

  /** Renames a folder by moving all its recipes to the new name. */
  const renameFolder = async (
    oldName: string,
    newName: string,
  ): Promise<boolean> => {
    if (!oldName || !newName || oldName === newName) return false;

    // Replaying is safe: the old folder is already gone, which the server
    // converges.
    const settled = await sendMove(
      { folder: oldName, moveTo: newName },
      t('recipes.renameFolderFailedRetry'),
    );

    if (settled.failure) return false;

    toastService.success(t('recipes.folderRenamed', { oldName, newName }));
    return true;
  };

  /** Deletes a folder: all its recipes become unfoldered. */
  const deleteFolder = async (folderName: string): Promise<boolean> => {
    if (!folderName) return false;

    const settled = await sendMove(
      { folder: folderName, moveTo: null },
      t('recipes.deleteFolderFailed'),
    );

    if (settled.failure) return false;

    toastService.success(t('recipes.folderDeleted', { folderName }));
    return true;
  };

  return {
    /** The action under way, if any. */
    running,
    renameFolder,
    deleteFolder,
  };
}
