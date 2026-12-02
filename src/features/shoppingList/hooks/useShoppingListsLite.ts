import { skipToken, useQuery } from '@apollo/client/react';
import { GetShoppingListsLiteDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { usePreservedNodes } from '#hooks/apollo/usePreservedConnection';
import { useDataState } from '#hooks/data/useDataState';
import {
  heldFetchPolicy,
  type StandDownOptions,
} from '#hooks/apollo/standDownOptions';
import { SHOPPING_LISTS_PAGE_SIZE } from './useShoppingListsQuery';
import { heldReplica } from '#replica/heldReplica';
import { useRowShoppingLists } from '#features/shoppingList/offline/useRowListReads';

/**
 * The account's shopping lists, metadata only — no items. Public because other
 * features' list pickers and onboarding read it, and a feature's `graphql/` is
 * private to it. It reads the collection the overview holds, so a picker shows
 * the lists offline once the overview has loaded, and asks for the overview's
 * page, so a picker that loads first leaves the overview whole.
 */
export function useShoppingListsLite(options: StandDownOptions = {}) {
  const onRows = heldReplica() !== null;
  const apollo = useApolloShoppingListsLite(
    onRows ? { ...options, skip: true } : options,
  );
  // Typed as the Apollo read, so the row store's answer cannot drift from it.
  const rows: ReturnType<typeof useApolloShoppingListsLite> = useRowListsLite(
    onRows && !options.skip,
    options.skip ?? false,
  );
  return onRows ? rows : apollo;
}

/** The lists from the row store, in the shape the Apollo read returns. */
function useRowListsLite(active: boolean, skip: boolean) {
  const { lists, held, loading, refetch } = useRowShoppingLists(active);
  const state = useDataState({
    loading,
    error: undefined,
    hasResult: held || lists.length > 0,
    isEmpty: lists.length === 0,
    skipped: skip,
  });
  return { lists, loading, state, refetch };
}

function useApolloShoppingListsLite({
  skip = false,
  fetchPolicy,
}: StandDownOptions = {}) {
  const { data, loading, error, refetch } = useQuery(
    GetShoppingListsLiteDocument,
    skip
      ? skipToken
      : {
          variables: { first: SHOPPING_LISTS_PAGE_SIZE },
          ...heldFetchPolicy(fetchPolicy),
        },
  );

  // A failed read answers `undefined`, not "no lists": keep the last answer.
  const lists = usePreservedNodes(
    data?.me?.shoppingListsConnection,
    'GetShoppingListsLite',
  );
  const state = useDataState({
    loading,
    error,
    hasResult: data !== undefined || lists.length > 0,
    isEmpty: lists.length === 0,
    skipped: skip,
  });

  return {
    lists,
    loading,
    state,
    // A query skipped from mount has no variables, so a refetch would send none.
    refetch: async () => {
      if (skip) return;
      await refetch();
    },
  };
}
