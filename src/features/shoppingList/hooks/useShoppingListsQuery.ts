import { useRowShoppingLists } from '#features/shoppingList/offline/useRowListReads';

/**
 * List METADATA only — no items, collaborators or home membership, which come
 * from `useShoppingListItemsQuery` for the selected list. Returns every list the
 * user has, home-based and personal, the archived ones apart;
 * `useShoppingListSelection` narrows it.
 */
export function useShoppingListsQuery() {
  const { lists, archivedLists, loading, held, refetch } =
    useRowShoppingLists(true);
  return {
    lists,
    archivedLists,
    loading,
    error: undefined,
    hasResult: held || lists.length > 0,
    refetch,
  };
}
