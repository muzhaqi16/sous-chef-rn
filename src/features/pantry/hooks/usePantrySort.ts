import { useAccount, useUpdateSettings } from '#entities/account/accountData';
import {
  DEFAULT_PANTRY_SORT,
  orderOf,
  sortOf,
  type PantrySort,
} from '#features/pantry/domain/pantrySort';

/**
 * The pantry's sort, the account's on every device, and its setter: a change
 * shows at once and is saved when online.
 */
export function usePantrySort() {
  const order = useAccount().account?.settings?.pantryItemOrder;
  const { updateSettings } = useUpdateSettings();

  const setSort = (sort: PantrySort) => {
    void updateSettings({ pantryItemOrder: orderOf(sort) });
  };

  return { ...(order ? sortOf(order) : DEFAULT_PANTRY_SORT), setSort };
}
