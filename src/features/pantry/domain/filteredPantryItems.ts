import { compareExpiry } from '#domain/expiry';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import {
  isExpired,
  isExpiringSoon,
} from '#entities/pantryItem/domain/stackExpiry';
import type { PageName } from '#features/catalog/domain/itemForm';
import type { PantryItemFilters } from './pantryItemFilters';

/** The lists Today's counts open. */
export type FilteredPantryItemsMode = 'lowStock' | 'expiring' | 'expired';

/**
 * What the server is asked for a list. Never nothing: a filter on the device
 * alone sees only the pages loaded, so past one page it would report "none".
 */
export function serverFiltersOf(
  mode: FilteredPantryItemsMode,
  today: string,
): PantryItemFilters {
  switch (mode) {
    // At or under its minimum: what Today counts, so tile and list agree. NOT
    // the `isLowStockAlertEnabled` opt-in, which is only a notification preference.
    case 'lowStock':
      return { lowStock: true };
    // `expiringSoon` has no lower bound, so both lists split what it returns.
    // `expirationDays` is not passed: `PantryStats.expiringCount` is always a
    // 7-day window, and a wider one would list items the badge never counted.
    case 'expiring':
    case 'expired':
      return { expiringSoon: true, today };
  }
}

/** The page of the edit form that holds what puts a stack on a list. */
export const EDIT_PAGE: Record<FilteredPantryItemsMode, PageName> = {
  lowStock: 'Inventory',
  expiring: 'Storage',
  expired: 'Storage',
};

type ListedStack = Pick<
  PantryItem,
  'quantity' | 'expiresOn' | 'expiryKind' | 'isLowStock'
>;

const byExpiry = (a: ListedStack, b: ListedStack): number =>
  compareExpiry(a.expiresOn, b.expiresOn);

/** The stacks a list shows, counted as Today counts them; the dated lists by date, the earliest first. */
export function listedStacks<S extends ListedStack>(
  stacks: readonly S[],
  mode: FilteredPantryItemsMode,
  today: string,
): S[] {
  switch (mode) {
    case 'lowStock':
      return stacks.filter(({ isLowStock }) => isLowStock);
    case 'expiring':
      return stacks
        .filter(stack => isExpiringSoon(stack, today))
        .sort(byExpiry);
    case 'expired':
      return stacks.filter(stack => isExpired(stack, today)).sort(byExpiry);
  }
}
