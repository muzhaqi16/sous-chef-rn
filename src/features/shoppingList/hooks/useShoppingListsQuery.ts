import {
  useRowShoppingLists,
  type ListedShoppingList,
} from '#features/shoppingList/offline/useRowListReads';

export type ShoppingListFromQuery = ListedShoppingList;

/**
 * List METADATA only — no items, collaborators or home membership, which come
 * from `useShoppingListItemsQuery` for the selected list. Returns every list the
 * user has, home-based and personal; `useShoppingListSelection` narrows it.
 */
export function useShoppingListsQuery() {
  const { lists, loading, held, refetch } = useRowShoppingLists(true);
  return {
    lists,
    loading,
    error: undefined,
    hasResult: held || lists.length > 0,
    refetch,
  };
}
