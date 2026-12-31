import { useDataState } from '#hooks/app/useDataState';
import { useRowShoppingLists } from '#features/shoppingList/offline/useRowListReads';

/**
 * The account's shopping lists, metadata only — no items. Public because other
 * features' list pickers and onboarding read it, and a feature's `graphql/` is
 * private to it. They are the lists the device holds, so a picker shows them
 * offline, less the archived ones, which nothing new goes to.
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
