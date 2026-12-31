import { useEffect, useState } from 'react';
import { selectedShoppingListId as selectionNow } from '#store/accessors';
import {
  useIsApiUnavailable,
  useShoppingListState,
  useUsesWithoutAccount,
} from '#store/useAppStore';
import type { ListSummary } from '#entities/shoppingList/domain/shoppingList';
import { readFeedAgain } from '#hooks/data/feedState';
import { watchListGone } from '#features/shoppingList/offline/useRowListReads';
import { useActiveShoppingListId } from './useActiveShoppingListId';

/**
 * Selection over ALL the user's lists. Auto-select fills a null selection (a
 * delete just nulls the id) and replaces one the lists lack; a PENDING id,
 * picked but not among them yet, holds it off until the feed has read again.
 * An archived list is shown when picked, or archived elsewhere while on
 * screen, and never selected by itself.
 */
export function useShoppingListSelection(
  lists: ListSummary[],
  archivedLists: ListSummary[],
) {
  const { selectedShoppingListId, setSelectedShoppingListId } =
    useShoppingListState();
  const offline = useIsApiUnavailable();
  const withoutAccount = useUsesWithoutAccount();

  const openListId = useActiveShoppingListId(lists);
  const everyList = [...lists, ...archivedLists];
  const selected = everyList.find(list => list.id === selectedShoppingListId);
  const isInLists = selected !== undefined;
  const activeListId = selected?.id ?? openListId;

  // An explicit switch (creating a list, say) can target a list the query results
  // do not hold yet; tracking it as pending stops auto-select overriding it.
  // Adjusting state during render, not an effect.
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [prevSelectedId, setPrevSelectedId] = useState(selectedShoppingListId);

  if (selectedShoppingListId !== prevSelectedId) {
    setPrevSelectedId(selectedShoppingListId);
    // A cleared pick (a deletion) waits for nothing, so auto-select fills it;
    // nor does one on a phone that holds every list there is.
    setPendingId(withoutAccount || isInLists ? null : selectedShoppingListId);
  }

  // Clear pending when the target list appears in query results
  if (pendingId && everyList.some(l => l.id === pendingId)) {
    setPendingId(null);
  }

  // A list just joined comes with this read; one it still leaves out is gone.
  // A read that fails settles nothing, so the next one to land does.
  useEffect(() => {
    if (!pendingId || offline) return;
    let waiting = true;
    const stopWatching = watchListGone(pendingId, () => setPendingId(null));
    void readFeedAgain().then(({ error }) => {
      if (waiting && !error) setPendingId(null);
    });
    return () => {
      waiting = false;
      stopWatching();
    };
  }, [pendingId, offline]);

  // Auto-select when lists load and current selection is invalid. Never over
  // a pending user selection: the cache hasn't caught up yet.
  useEffect(() => {
    if (!activeListId || isInLists || pendingId) return;
    // A pick made as this render landed, such as a link's, stands.
    if (selectionNow() !== selectedShoppingListId) return;
    setSelectedShoppingListId(activeListId);
  }, [
    activeListId,
    isInLists,
    pendingId,
    selectedShoppingListId,
    setSelectedShoppingListId,
  ]);

  // The list on screen, for its reads and for everything done to it: the
  // persisted id is trusted before the lists load, so nothing waits on them.
  // A stale id reads as null data and the auto-select effect falls back to
  // the default list.
  const currentListId = selectedShoppingListId ?? activeListId;

  return {
    currentListId,
    currentList: everyList.find(list => list.id === currentListId),
    setSelectedShoppingListId,
  };
}
