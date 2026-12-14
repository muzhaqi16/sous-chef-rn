import { compareExpiry } from '#domain/expiry';
import type { PantryItemBatch } from './pantryItem';

type Ordered = Pick<PantryItemBatch, 'status' | 'expiresOn' | 'batchNumber'>;

const isActive = (batch: Ordered) => batch.status === 'ACTIVE';

/**
 * The order a stack's batches are used in: active ones first, soonest to
 * expire first (FIFO); used-up and thrown-out ones after, oldest first.
 */
export const byUseOrder = (a: Ordered, b: Ordered): number => {
  if (isActive(a) !== isActive(b)) return isActive(a) ? -1 : 1;
  if (!isActive(a)) return a.batchNumber - b.batchNumber;
  return (
    compareExpiry(a.expiresOn, b.expiresOn) || a.batchNumber - b.batchNumber
  );
};

/** The batches still in use, in the order they are used. */
export const activeInUseOrder = <T extends Ordered>(
  batches: readonly T[],
): T[] => batches.filter(isActive).sort(byUseOrder);
