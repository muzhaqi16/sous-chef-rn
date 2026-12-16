import { useIsCreateUnconfirmed } from '#hooks/offline/useIsCreateUnconfirmed';
import { useLineDetail } from '#entities/shoppingList/shoppingListData';
import { useRowLineGone } from '#features/shoppingList/offline/useRowListReads';
import { readFeedAgain } from '#hooks/data/feedState';
import { useDataState } from '#hooks/app/useDataState';
import { useIsApiUnavailable } from '#store/useAppStore';

/** The line a detail screen shows: its row, which the feed keeps whole. */
export function useShoppingListItemDetail(itemId: string, listId: string) {
  // A line created on this device owns its id before the server does, so a
  // line it lacks could only be one whose create is still on its way.
  const isUnconfirmed = useIsCreateUnconfirmed(itemId);

  const item = useLineDetail(itemId);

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
    void readFeedAgain();
  };

  return { item, notFound, state, retry };
}
