// Convenience composition; new code should reach for the individual hooks.

import { usePurchaseListLine } from '#features/shoppingList/offline/listWrites';
import { useRemoveShoppingItem } from './useRemoveShoppingItem';

export function useShoppingListItemMutations(
  listId: string | null | undefined,
) {
  const { removeItem } = useRemoveShoppingItem({ listId });
  const { toggleBought, recordPurchase } = usePurchaseListLine();

  return {
    removeItem,
    toggleItem: toggleBought,
    recordPurchase,
  };
}
