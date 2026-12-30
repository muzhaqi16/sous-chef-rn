import { errorService } from '#services/errorService';
import { useFinishedFood } from '#features/pantry/hooks/useFinishedFood';
import { usePantryJobs } from '#features/pantry/hooks/usePantryJobs';
import { useTranslation } from '#i18n';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';

interface UsePantryItemActionsOptions {
  pantryId: string | undefined;
  /** Whether the item went; a refusal is said where it is met. */
  removeItem: (id: string) => Promise<boolean>;
  navigateTo: {
    pantryItem: (params: { itemId: string }) => void;
  };
}

/** What a row of the pantry list does: the jobs on its stock, edit and delete. */
export function usePantryItemActions({
  pantryId,
  removeItem,
  navigateTo,
}: UsePantryItemActionsOptions) {
  const { t } = useTranslation('pantry');
  const jobs = usePantryJobs(pantryId);
  const { stacksOf, otherNamesOf } = useFinishedFood();

  const handleEditItem = (itemId: string) => {
    navigateTo.pantryItem({ itemId });
  };

  /**
   * What deleting a finished food took with it, read while its rows are here:
   * a swipe asks nothing first, so it is said after.
   */
  const deletedWords = (itemId: string) => {
    const finished = stacksOf(itemId).find(({ id }) => id === itemId);
    if (!finished) return null;
    const names = otherNamesOf(itemId);
    return {
      title: t('deleteItem.done', { name: finished.name }),
      detail: names
        ? t('deleteItem.withOthers', { names })
        : t('deleteItem.withIt'),
    };
  };

  const handleDeleteItem = async (itemId: string) => {
    try {
      const deleted = deletedWords(itemId);
      if (!(await removeItem(itemId))) return;
      if (deleted) {
        toastService.success(deleted.title, { detail: deleted.detail });
      }
      Telemetry.trackEvent('delete_pantry_item_success', { item_id: itemId });
    } catch (error) {
      errorService.reportError(error, {
        operation: 'Error deleting pantry item:',
      });
    }
  };

  return { jobs, handleEditItem, handleDeleteItem };
}
