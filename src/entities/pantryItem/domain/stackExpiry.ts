import { addDaysToKey, daysBetweenKeys, toDateKey } from '#domain/dateKey';
import {
  estimateKindOf,
  expiryAlert,
  isDiscardedOn,
  readExpiry,
  type ExpiryKind,
} from '#domain/expiry';
import {
  isInFreezer,
  type PantryItem,
  type PantryItemBatch,
  type StackStorage,
} from './pantryItem';
import type { PantryItemDetail } from './pantryItemDetail';

interface DatedStack {
  readonly quantity: number;
  readonly expiresOn: string | null;
  readonly expiryKind: ExpiryKind | null;
}

const alertOf = (
  { quantity, expiresOn, expiryKind }: DatedStack,
  today: string,
) =>
  quantity > 0 ? expiryAlert(readExpiry(expiresOn, expiryKind, today)) : null;

/** You still have some, and its row warns: due within the window, or a guess only just past. */
export const isExpiringSoon = (stack: DatedStack, today: string): boolean =>
  alertOf(stack, today) === 'warning';

/** You still have some, and its row says expired. A date of today is expiring. */
export const isExpired = (stack: DatedStack, today: string): boolean =>
  alertOf(stack, today) === 'danger';

/**
 * Whether the stack holds stock to discard as expired. The server discards the
 * batches past their date and refuses where none is, whatever the condition
 * says; a stack holding none goes whole.
 */
export const hasExpiredStock = (
  stack: Pick<
    PantryItemDetail,
    | 'quantity'
    | 'condition'
    | 'activeBatchCount'
    | 'earliestBatchExpiresOn'
    | 'expiresOn'
  >,
  batches: readonly Pick<PantryItemBatch, 'status' | 'expiresOn'>[],
  today: string,
): boolean =>
  stack.activeBatchCount === 0 && batches.length === 0
    ? stack.quantity > 0 &&
      (stack.condition === 'EXPIRED' || isDiscardedOn(stack.expiresOn, today))
    : (stack.quantity > 0 &&
        isDiscardedOn(stack.earliestBatchExpiresOn, today)) ||
      batches.some(
        ({ status, expiresOn }) =>
          status === 'ACTIVE' && isDiscardedOn(expiresOn, today),
      );

/**
 * The day stock bought today expires where nobody gives one, as the API
 * estimates it: its item's shelf life from today. Null where only the server
 * can say: no shelf life is held, or the stack is frozen and its item is not
 * sold so, or the reverse.
 */
export function estimatedExpiryOf(
  stack: StackStorage & Pick<PantryItem, 'shelfLifeDays'>,
  today: string,
): string | null {
  const { shelfLifeDays, itemStorageState } = stack;
  const isKeptAsSold = isInFreezer(stack) === (itemStorageState === 'FROZEN');
  return shelfLifeDays !== null && shelfLifeDays > 0 && isKeptAsSold
    ? addDaysToKey(today, shelfLifeDays)
    : null;
}

/**
 * The date a package opened since had while it was sealed: one a person set,
 * which an opening leaves, else the guess its opening replaced. Null where the
 * device can't work that out. A later date than the guess was given since.
 */
export function dateWhileSealed(
  stack: StackStorage & Pick<PantryItem, 'shelfLifeDays'>,
  batch: Pick<
    PantryItemBatch,
    'expiresOn' | 'expiryKind' | 'isExpiryManual' | 'createdAt'
  >,
): Pick<PantryItemBatch, 'expiresOn' | 'expiryKind'> {
  const { expiresOn, expiryKind } = batch;
  if (batch.isExpiryManual) return { expiresOn, expiryKind };
  const arrivedOn = toDateKey(new Date(batch.createdAt));
  const guessed = estimatedExpiryOf(stack, arrivedOn);
  if (guessed === null) return { expiresOn: null, expiryKind: null };
  return expiresOn !== null && expiresOn > guessed
    ? { expiresOn, expiryKind }
    : {
        expiresOn: guessed,
        expiryKind: estimateKindOf(daysBetweenKeys(arrivedOn, guessed)),
      };
}
