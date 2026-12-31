import { errorService } from '#services/errorService';
import { deletedText } from '#features/pantry/hooks/finishedFood';
import { usePantryJobs } from '#features/pantry/hooks/usePantryJobs';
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
  const jobs = usePantryJobs(pantryId);

  const handleEditItem = (itemId: string) => {
    navigateTo.pantryItem({ itemId });
  };

  const handleDeleteItem = async (itemId: string) => {
    try {
      const said = deletedText(itemId);
      if (!(await removeItem(itemId))) return;
      if (said) toastService.success(said);
      Telemetry.trackEvent('delete_pantry_item_success', { item_id: itemId });
    } catch (error) {
      errorService.reportError(error, {
        operation: 'Error deleting pantry item:',
      });
    }
  };

  return { jobs, handleEditItem, handleDeleteItem };
}
