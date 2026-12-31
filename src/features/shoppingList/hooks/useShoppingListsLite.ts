import { useDataState } from '#hooks/app/useDataState';
import { useRowShoppingLists } from '#features/shoppingList/offline/useRowListReads';

/**
 * The lists the device holds, without their items, for other features' pickers.
 * The archived ones are left out: nothing new goes to them.
 */
export function useShoppingListsLite({
  skip = false,
}: { skip?: boolean } = {}) {
  const { lists, held, loading, refetch } = useRowShoppingLists(!skip);
  const state = useDataState({
    loading,
    error: undefined,
    hasResult: held || lists.length > 0,
    isEmpty: lists.length === 0,
    skipped: skip,
  });
  return { lists, loading, state, refetch };
}
