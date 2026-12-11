import { useRowListDetail } from '#features/shoppingList/offline/useRowListReads';

/**
 * List details WITHOUT items — permissions, collaborators, home membership.
 * The items come separately from `usePaginatedShoppingItems`.
 */
export function useShoppingListItemsQuery(listId: string | null | undefined) {
  const { shoppingList, notFound, loading } = useRowListDetail(listId ?? null);
  return { shoppingList, notFound, loading };
}
