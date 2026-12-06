import { useIsCreateUnconfirmed } from '#hooks/offline/useIsCreateUnconfirmed';
import { useListLine } from '#features/shoppingList/offline/useListLine';
import {
  retryRowRead,
  useRowLineGone,
} from '#features/shoppingList/offline/useRowListReads';
import { useDataState } from '#hooks/data/useDataState';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';

/** The line a detail screen shows: its row, which the feed keeps whole. */
export function useShoppingListItemDetail(itemId: string, listId: string) {
  // A line created on this device owns its id before the server does, so a
  // line it lacks could only be one whose create is still on its way.
  const isUnconfirmed = useIsCreateUnconfirmed(itemId);

  const item = useListLine(itemId);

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

  return { item, notFound, state, retry };
}
