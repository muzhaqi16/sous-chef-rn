import { useRowListDetail } from '#features/shoppingList/offline/useRowListReads';

export function useShoppingListDetails(listId: string | undefined) {
  const { shoppingList, loading, refetch, collaborators, ownerships } =
    useRowListDetail(listId ?? null);
  return {
    shoppingList,
    loading,
    hasResult: shoppingList !== null,
    refetch,
    name: shoppingList?.name ?? '',
    collaborators,
    ownerships,
    isShared: collaborators.length > 0,
  };
}
