import { skipToken, useQuery } from '@apollo/client/react';
import { useListFragment } from '#features/shoppingList/offline/useRowFragment';
import { heldReplica } from '#replica/localReplica';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { resolveCurrency, usePreferredCurrency } from '#domain/money';
import {
  ListCurrencyDocument,
  UseListCurrency_ListFragmentDoc,
} from './useListCurrency.generated';

/**
 * The currency a price recorded on the list is in: the list's own, else the
 * account's, as the API records one. Null until the device has read the list,
 * which it then asks for: the account's would name the wrong currency. With
 * the replica open the feed reads every list, so it asks nothing.
 */
export function useListCurrency(
  listId: string | null | undefined,
): string | null {
  const preferred = usePreferredCurrency();
  const read = useListFragment({
    fragment: UseListCurrency_ListFragmentDoc,
    fragmentName: 'useListCurrency_list',
    id: listId ?? null,
  });
  const { error } = useQuery(
    ListCurrencyDocument,
    listId && !read.complete && !heldReplica()
      ? { variables: { id: listId }, fetchPolicy: 'cache-first' }
      : skipToken,
  );
  useApolloErrorLogger(ListCurrencyDocument, error);
  if (!read.complete) return null;
  return resolveCurrency(
    read.data.currency ? { code: read.data.currency } : null,
    preferred,
  );
}
