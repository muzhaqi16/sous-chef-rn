import { useRowShoppingLists } from '#features/shoppingList/offline/useRowListReads';

/**
 * Every list the user has, home and personal, the archived ones apart. METADATA
 * only: the selected list's items come from `useShoppingListItemsQuery`.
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
