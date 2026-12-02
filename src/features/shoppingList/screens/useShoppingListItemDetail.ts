import { skipToken, useQuery } from '@apollo/client/react';
import { GetShoppingListItemDocument } from './useShoppingListItemDetail.generated';
import { ItemDetail_ShoppingListItemFragmentDoc } from './ItemDetail.generated';
import { useIsCreateUnconfirmed } from '#hooks/offline/useIsCreateUnconfirmed';
import {
  useLineFragment,
  useLinePartial,
} from '#features/shoppingList/offline/useRowFragment';
import {
  retryRowRead,
  useRowLineGone,
} from '#features/shoppingList/offline/useRowListReads';
import { heldReplica } from '#replica/heldReplica';
import { useDataState } from '#hooks/data/useDataState';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';

/**
 * The line a detail screen shows: with the replica open, its row, which the
 * feed keeps whole; else what the cache holds now, the rest once fetched.
 */
export function useShoppingListItemDetail(itemId: string, listId: string) {
  // A line created on this device owns its id before the server does, so a
  // fetch before the create lands could only answer that there is no such line.
  const isUnconfirmed = useIsCreateUnconfirmed(itemId);
  const onRows = heldReplica() !== null;

  // Fetches the detail-only fields into the entity read below. Its own `data`
  // is read only for a miss: the list's row is a subset of the detail, so the
  // query reads nothing from the cache until it has answered once.
  const { data, loading, error, refetch } = useQuery(
    GetShoppingListItemDocument,
    isUnconfirmed || onRows
      ? skipToken
      : { variables: { id: itemId }, fetchPolicy: 'cache-and-network' },
  );

  // Keyed by ENTITY, so the row the list cached renders at once — offline too —
  // and a write made elsewhere (AddEditItem) refreshes it without a refetch.
  // Partial until the detail answers; without a name nothing was cached.
  const live = useLineFragment({
    fragment: ItemDetail_ShoppingListItemFragmentDoc,
    fragmentName: 'ItemDetail_shoppingListItem',
    id: itemId,
  });
  // With the replica open the list's row is there, offline too.
  const held = useLinePartial({
    fragment: ItemDetail_ShoppingListItemFragmentDoc,
    fragmentName: 'ItemDetail_shoppingListItem',
    id: itemId,
  });
  const item =
    live.complete || live.data.itemName !== undefined ? live.data : held;

  // Every by-id query reports a removed line as an explicit null; on rows, a
  // line its held list lacks is gone. Trusted only once the create is
  // acknowledged, and only from a settled read.
  const lineGone = useRowLineGone(onRows ? listId : null);
  const notFound =
    !isUnconfirmed &&
    (onRows
      ? item === null && lineGone
      : !loading && !error && data?.shoppingListItem === null);
  const isOffline = useIsApiUnavailable();

  const state = useDataState({
    // Skipped while unconfirmed: the acknowledgement is what fires the fetch.
    // On rows it waits for the feed, which offline does not come.
    loading: onRows
      ? item === null && !notFound && !isOffline
      : loading || isUnconfirmed,
    error,
    hasResult: item !== null,
    isEmpty: item === null,
  });

  const retry = () => {
    if (isUnconfirmed) return;
    void (onRows ? retryRowRead() : refetch());
  };

  return {
    item,
    // For a section made only of fields the list's row never caches.
    detail: live.complete ? live.data : null,
    /** Offline with only the list's row, so the rest needs a connection. */
    heldOnly: isOffline && item !== null && !live.complete,
    notFound,
    state,
    retry,
  };
}
