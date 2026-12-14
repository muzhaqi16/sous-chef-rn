import { byUseOrder } from '#entities/pantryItem/domain/batchOrder';
import { usePantryItemBatches } from '#entities/pantryItem/pantryItemData';

/** A stack's batch ledger: the ones in use first, in the order they are used. */
export function usePantryBatchHistory(pantryItemId: string) {
  const batches = [...usePantryItemBatches(pantryItemId)].sort(byUseOrder);
  return {
    batches,
    activeCount: batches.filter(batch => batch.status === 'ACTIVE').length,
  };
}
