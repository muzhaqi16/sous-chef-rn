import type { PantryItemBatchFragment } from '#entities/pantryItem/batches.generated';
import { BatchStatus } from '#graphql/generated/schemaTypes';
import { compareExpiry } from '#domain/expiry';
import { useRowBatches } from '#features/pantry/offline/useRowBatches';

/** Active batches first in FIFO order, then the inactive history. */
const byActiveThenExpiry = (
  a: PantryItemBatchFragment,
  b: PantryItemBatchFragment,
) => {
  const aActive = a.status === BatchStatus.Active ? 0 : 1;
  const bActive = b.status === BatchStatus.Active ? 0 : 1;
  if (aActive !== bActive) return aActive - bActive;
  if (aActive === 1) return a.batchNumber - b.batchNumber;
  return (
    compareExpiry(a.expiresOn, b.expiresOn) || a.batchNumber - b.batchNumber
  );
};

/** A stack's batch ledger, as the pantry's rows hold every batch of it. */
export function usePantryBatchHistory(pantryItemId: string) {
  const batches = [...useRowBatches(pantryItemId)].sort(byActiveThenExpiry);
  return {
    batches,
    activeCount: batches.filter(batch => batch.status === BatchStatus.Active)
      .length,
  };
}
