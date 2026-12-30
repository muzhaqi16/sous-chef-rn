import { errorService } from '#services/errorService';
import { useFinishedFood } from '#features/pantry/hooks/useFinishedFood';
import { usePantryJobs } from '#features/pantry/hooks/usePantryJobs';
import { useTranslation } from '#i18n';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';

interface UsePantryItemActionsOptions {
  pantryId: string | undefined;
  removeItem: (id: string) => Promise<void>;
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

  /** A swipe asks nothing first, so what a finished food takes with it is said after. */
  const sayDeleted = (itemId: string) => {
    const finished = stacksOf(itemId).find(({ id }) => id === itemId);
    if (!finished) return;
    const names = otherNamesOf(itemId);
    toastService.success(t('deleteItem.done', { name: finished.name }), {
      detail: names
        ? t('deleteItem.withOthers', { names })
        : t('deleteItem.withIt'),
    });
  };

  const handleDeleteItem = async (itemId: string) => {
    try {
      sayDeleted(itemId);
      await removeItem(itemId);
      Telemetry.trackEvent('delete_pantry_item_success', { item_id: itemId });
    } catch (error) {
      errorService.reportError(error, {
        operation: 'Error deleting pantry item:',
      });
    }
  };

  return { jobs, handleEditItem, handleDeleteItem };
}
