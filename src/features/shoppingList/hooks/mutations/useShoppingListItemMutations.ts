// Convenience composition; new code should reach for the individual hooks.

import { useRemoveShoppingItem } from './useRemoveShoppingItem';
import { useToggleShoppingItem } from './useToggleShoppingItem';

export function useShoppingListItemMutations(
  listId: string | null | undefined,
) {
  const { removeItem } = useRemoveShoppingItem({ listId });
  const { toggleItem, recordPurchase } = useToggleShoppingItem({ listId });

  return {
    removeItem,
    toggleItem,
    recordPurchase,
  };
}
