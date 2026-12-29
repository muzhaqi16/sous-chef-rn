import { addDaysToKey } from '#domain/dateKey';
import { expiryAlert, readExpiry, type ExpiryKind } from '#domain/expiry';
import { isInFreezer, type PantryItem, type StackStorage } from './pantryItem';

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
