import { activeShoppingListId } from '#features/shoppingList/domain/activeList';
import { useSelectedShoppingListId } from '#store/useAppStore';

export function useActiveShoppingListId(
  lists: readonly { id: string; isDefault: boolean }[],
): string | undefined {
  return activeShoppingListId(lists, useSelectedShoppingListId());
}
