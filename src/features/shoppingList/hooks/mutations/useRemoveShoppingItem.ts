import { useRemoveListLines } from '#features/shoppingList/offline/listWrites';

interface UseRemoveShoppingItemOptions {
  listId: string | null | undefined;
}

interface UseRemoveShoppingItemReturn {
  /** `true` once the row is gone or its removal is queued; `false` when refused. */
  removeItem: (itemId: string) => Promise<boolean>;
}

export function useRemoveShoppingItem({
  listId,
}: UseRemoveShoppingItemOptions): UseRemoveShoppingItemReturn {
  const { removeLine } = useRemoveListLines();

  const removeItem = async (itemId: string): Promise<boolean> =>
    listId ? removeLine(listId, itemId) : false;

  return { removeItem };
}
