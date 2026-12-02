import { skipToken, useQuery } from '@apollo/client/react';
import {
  GetShoppingListsLiteDocument,
  type GetShoppingListsLiteQuery,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { extractNodes } from '#utils/connectionUtils';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { errorService } from '#services/errorService';
import { isAbortError } from '#features/shoppingList/utils/abort';
import { heldReplica } from '#replica/heldReplica';
import { useRowShoppingLists } from '#features/shoppingList/offline/useRowListReads';

type ShoppingListEdge = NonNullable<
  GetShoppingListsLiteQuery['me']
>['shoppingListsConnection']['edges'][number];
export type ShoppingListFromQuery = NonNullable<
  NonNullable<ShoppingListEdge>['node']
>;

// Every reader of `me.shoppingListsConnection` asks for this page: `first` is
// not a key argument, so a smaller page read first answers the overview offline.
export const SHOPPING_LISTS_PAGE_SIZE = 50;

/**
 * List METADATA only — no items, collaborators or home membership, which come
 * from `useShoppingListItemsQuery` for the selected list. Returns every list the
 * user has, home-based and personal; `useShoppingListSelection` narrows it.
 */
export function useShoppingListsQuery() {
  const onRows = heldReplica() !== null;
  const apollo = useApolloShoppingListsQuery(onRows);
  const rows = useRowShoppingLists(onRows);
  // Typed as the Apollo read, so the row store's answer cannot drift from it.
  const fromRows: ReturnType<typeof useApolloShoppingListsQuery> = {
    lists: rows.lists,
    loading: rows.loading,
    error: undefined,
    hasResult: rows.held || rows.lists.length > 0,
    refetch: rows.refetch,
  };
  return onRows ? fromRows : apollo;
}

function useApolloShoppingListsQuery(skip: boolean) {
  const { data, previousData, loading, error, refetch } = useQuery(
    GetShoppingListsLiteDocument,
    skip ? skipToken : { variables: { first: SHOPPING_LISTS_PAGE_SIZE } },
  );

  useApolloErrorLogger(GetShoppingListsLiteDocument, error);

  const refetchLists = async () => {
    try {
      await refetch();
    } catch (refetchError) {
      if (isAbortError(refetchError)) return;
      errorService.reportError(refetchError, {
        operation: 'ShoppingListsQuery.refetch',
      });
    }
  };

  // Falls back to the previous result so a failed refetch keeps the lists on screen.
  const currentNodes = extractNodes(data?.me?.shoppingListsConnection);
  const previousNodes = extractNodes(previousData?.me?.shoppingListsConnection);
  const lists: ShoppingListFromQuery[] =
    currentNodes.length > 0 ? currentNodes : previousNodes;

  return {
    lists,
    loading,
    error,
    // `data !== undefined` — a response arrived, empty or not. `previousData`
    // counts too: a failed refetch over lists we already have is not "we never
    // got an answer".
    hasResult: data !== undefined || previousData !== undefined,
    refetch: refetchLists,
  };
}
