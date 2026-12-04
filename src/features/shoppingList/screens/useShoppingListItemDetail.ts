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
import { useDataState } from '#hooks/data/useDataState';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';

/**
 * The line a detail screen shows: its row, which the feed keeps whole. Fields
 * only a detail read selects are not held, so `detail` waits for them.
 */
export function useShoppingListItemDetail(itemId: string, listId: string) {
  // A line created on this device owns its id before the server does, so a
  // line it lacks could only be one whose create is still on its way.
  const isUnconfirmed = useIsCreateUnconfirmed(itemId);

  const live = useLineFragment({
    fragment: ItemDetail_ShoppingListItemFragmentDoc,
    fragmentName: 'ItemDetail_shoppingListItem',
    id: itemId,
  });
  const held = useLinePartial({
    fragment: ItemDetail_ShoppingListItemFragmentDoc,
    fragmentName: 'ItemDetail_shoppingListItem',
    id: itemId,
  });
  const item =
    live.complete || live.data.itemName !== undefined ? live.data : held;

  // A line its held list lacks is gone, once the create is acknowledged.
  const lineGone = useRowLineGone(listId);
  const notFound = !isUnconfirmed && item === null && lineGone;
  const isOffline = useIsApiUnavailable();

  const state = useDataState({
    // It waits for the feed, which offline does not come.
    loading: item === null && !notFound && !isOffline,
    hasResult: item !== null,
    isEmpty: item === null,
  });

  const retry = () => {
    if (isUnconfirmed) return;
    void retryRowRead();
  };

  return {
    item,
    // For a section made only of fields the list's row never holds.
    detail: live.complete ? live.data : null,
    /** Offline with only the list's row, so the rest needs a connection. */
    heldOnly: isOffline && item !== null && !live.complete,
    notFound,
    state,
    retry,
  };
}
