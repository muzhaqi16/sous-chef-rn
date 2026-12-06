import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';
import { compareExpiry } from '#domain/expiry';
import { useRowBatches } from '#features/pantry/offline/useRowBatches';

/** Active batches first in FIFO order, then the inactive history. */
const byActiveThenExpiry = (a: PantryItemBatch, b: PantryItemBatch) => {
  const aActive = a.status === 'ACTIVE' ? 0 : 1;
  const bActive = b.status === 'ACTIVE' ? 0 : 1;
  if (aActive !== bActive) return aActive - bActive;
  if (aActive === 1) return a.batchNumber - b.batchNumber;
  return (
    compareExpiry(a.expiresOn, b.expiresOn) || a.batchNumber - b.batchNumber
  );
};

/** A stack's batch ledger, as the pantry's rows hold every batch of it. */
export function usePantryBatchHistory(pantryItemId: string) {
  const batches: PantryItemBatch[] = [...useRowBatches(pantryItemId)].sort(
    byActiveThenExpiry,
  );
  return {
    batches,
    activeCount: batches.filter(batch => batch.status === 'ACTIVE').length,
  };
}
