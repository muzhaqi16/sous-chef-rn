import { errorService } from '#services/errorService';
import { usePantryJobs } from '#features/pantry/hooks/usePantryJobs';
import { Telemetry } from '#services/telemetry';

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
  const jobs = usePantryJobs(pantryId);

  const handleEditItem = (itemId: string) => {
    navigateTo.pantryItem({ itemId });
  };

  const handleDeleteItem = async (itemId: string) => {
    try {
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
