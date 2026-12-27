import { useEffect, useState } from 'react';
import { selectedShoppingListId as selectionNow } from '#store/accessors';
import { useShoppingListState } from '#store/useAppStore';
import type { ListSummary } from '#entities/shoppingList/domain/shoppingList';
import { useActiveShoppingListId } from './useActiveShoppingListId';

const EMPTY_DENIED: ReadonlySet<string> = new Set();

/**
 * Selection over ALL the user's lists. Auto-select fills a null selection (a
 * delete just nulls the id); a PENDING id, created but not yet queried,
 * suppresses it, and a DENIED id (FORBIDDEN or null read) is excluded for good.
 */
export function useShoppingListSelection(
  allLists: ListSummary[],
  deniedListIds: ReadonlySet<string> = EMPTY_DENIED,
) {
  const { selectedShoppingListId, setSelectedShoppingListId } =
    useShoppingListState();

  // Exclude lists the user has lost access to but whose cache entry hasn't been
  // dropped from the lite query yet. Skip the filter allocation when none denied.
  const lists = deniedListIds.size
    ? allLists.filter(l => !deniedListIds.has(l.id))
    : allLists;

  const activeListId = useActiveShoppingListId(lists);
  const isInLists = activeListId === selectedShoppingListId;

  // An explicit switch (creating a list, say) can target a list the query results
  // do not hold yet; tracking it as pending stops auto-select overriding it.
  // Adjusting state during render, not an effect.
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [prevSelectedId, setPrevSelectedId] = useState(selectedShoppingListId);

  if (selectedShoppingListId !== prevSelectedId) {
    setPrevSelectedId(selectedShoppingListId);
    // A cleared pick (a deletion) waits for nothing, so auto-select fills it.
    setPendingId(
      lists.some(l => l.id === selectedShoppingListId)
        ? null
        : selectedShoppingListId,
    );
  }

  // Clear pending when the target list appears in query results
  if (pendingId && lists.some(l => l.id === pendingId)) {
    setPendingId(null);
  }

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
    currentList: lists.find(list => list.id === currentListId),
    setSelectedShoppingListId,
  };
}
