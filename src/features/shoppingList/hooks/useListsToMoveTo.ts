import { useShoppingListsLite } from '#features/shoppingList/hooks/useShoppingListsLite';

/** The lists to shop from, `listId` apart, that the viewer may add items to. */
export function useListsToMoveTo(listId: string | undefined) {
  const { lists } = useShoppingListsLite({ skip: !listId });
  return lists.filter(list => list.id !== listId && !list.addRefusal);
}
