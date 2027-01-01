import { useEffect, useState } from 'react';

import { useIsApiUnavailable, useUser } from '#store/useAppStore';
import { useDataState } from '#hooks/app/useDataState';
import { useOfflineAwareError } from '#hooks/app/useOfflineAwareError';
import {
  isInArchive,
  type ListSummary,
} from '#entities/shoppingList/domain/shoppingList';
import { requirePlatform } from '#platform/install';
import { isShoppingListOwner } from '#features/shoppingList/utils/ownershipHelpers';
import { canDeleteShoppingList } from '#features/shoppingList/domain/shoppingListPermissions';
import { useViewerHomeRoles } from '#features/home/hooks/useViewerMembership';
import { resolveImageUrl } from '#utils/imageUtils';
import { scheduleIdle } from '#utils/scheduleIdle';
import { useShowShoppingListImages } from '#features/shoppingList/hooks/useShowShoppingListImages';
import { useShoppingListsQuery } from './useShoppingListsQuery';
import { useShoppingListSelection } from './useShoppingListSelection';
import { useShoppingListTransformMulti } from './useShoppingListTransform';
import { useShoppingListManagement } from './useShoppingListManagement';
import { useShoppingListPermissions } from './useShoppingListPermissions';

/** A list on screen that could not be read, and whether trying was possible. */
type UnreadableList = 'offline' | 'error';

/** Facade for the shopping list screen: lists, selection, items, transform. */
export function useShoppingListScreen() {
  const user = useUser();

  const {
    lists,
    archivedLists,
    loading: listsLoading,
    error: listsError,
    hasResult: listsHasResult,
    refetch: refetchLists,
  } = useShoppingListsQuery();

  const { currentListId, currentList, setSelectedShoppingListId } =
    useShoppingListSelection(lists, archivedLists);

  const {
    unpurchasedItems: filteredUnpurchasedItems,
    purchasedItems: filteredPurchasedItems,
    rawUnpurchasedItems,
    rawPurchasedItems,
    shoppingList: currentListDetails,
    detailsLoading,
    loading: itemsLoading,
    error,
    isTransitioning,
    totalCountUnpurchased,
    totalCountPurchased,
    loadMoreUnpurchased,
    hasMoreUnpurchased,
    isLoadingMoreUnpurchased,
    loadMorePurchased,
    hasMorePurchased,
    isLoadingMorePurchased,
    searchQuery,
    setSearchQuery,
    removeItem,
    toggleItem,
    recordPurchase,
  } = useShoppingListManagement(currentListId);

  // Turning images off waits for pull-to-refresh; turning them on is immediate.
  const showImagesPreference = useShowShoppingListImages();
  const [displayedShowImages, setDisplayedShowImages] =
    useState(showImagesPreference);

  if (showImagesPreference && !displayedShowImages) {
    setDisplayedShowImages(true);
  }

  // The no-lists state retries through here too. One catch-up of the feed
  // reads the lists and the open list's lines alike.
  const refetchWithImageSync = () => {
    setDisplayedShowImages(showImagesPreference);
    return refetchLists();
  };

  // These reach FlashList as-is — NEVER through `useDeferredValue` or a
  // transition. FlashList truncates its layout table during render and re-indexes
  // at commit; only an interruptible render leaves a gap where a native
  // `onLayout` throws "index out of bounds, not enough layouts", fatal in
  // release. See docs/flashlist-layout-index-race.md.
  const { unpurchasedItems, purchasedItems } = useShoppingListTransformMulti({
    rawUnpurchasedItems: filteredUnpurchasedItems,
    rawPurchasedItems: filteredPurchasedItems,
  });

  const { roles: homeRoles } = useViewerHomeRoles();
  const withOwnership = (list: ListSummary) => {
    const isOwner = isShoppingListOwner(list, user?.id);
    return {
      ...list,
      _isOwner: isOwner,
      _canDelete: canDeleteShoppingList(
        isOwner,
        list.homeId ? homeRoles.get(list.homeId) : undefined,
      ),
    };
  };

  // Warm the disk cache, deferred to idle so it does not compete with in-flight
  // queries during the critical load.
  useEffect(() => {
    if (!displayedShowImages) return;
    if (rawUnpurchasedItems.length > 0 || rawPurchasedItems.length > 0) {
      const urls = [...rawUnpurchasedItems, ...rawPurchasedItems]
        .map(item => resolveImageUrl(item))
        .filter((url): url is string => !!url);
      if (urls.length > 0) {
        return scheduleIdle(() => {
          requirePlatform('imagePrefetch').prefetch(urls);
        });
      }
    }
  }, [rawUnpurchasedItems, rawPurchasedItems, displayedShowImages]);

  const loading = listsLoading || itemsLoading;
  const hasUIItems = unpurchasedItems.length > 0 || purchasedItems.length > 0;

  // Measured on the rows the list would actually RENDER: adding a term for the
  // unfiltered rows makes a search that matches none of them read as "still
  // loading" and show skeletons over an answer that has already arrived.
  const isLoadingInitial = !hasUIItems && loading;

  const permissions = useShoppingListPermissions(currentListDetails, user?.id);

  // Classified on the LIST query, not the items query: with no lists there is
  // no list to have items for, so the question is only whether the list fetch
  // succeeded, failed, or was never attempted.
  const listsState = useDataState({
    loading: listsLoading,
    error: listsError,
    hasResult: listsHasResult,
    // An archived list on screen is a list to show, with none to shop from.
    isEmpty: lists.length === 0 && !currentList,
  });

  const hasLines =
    rawUnpurchasedItems.length > 0 || rawPurchasedItems.length > 0;
  const linesFailure = useOfflineAwareError(error, hasLines);
  const networkWithheld = useIsApiUnavailable();

  // With permissions unknown (the detail request failed, or was never cached)
  // the list offers a retry: read-only would claim a refusal never sent. Gated on
  // the DETAIL query's loading; the item flags settle first and would flash this.
  const permissionsUnread =
    !detailsLoading && !loading && !permissions.resolved;
  // A failed line read with nothing held is not an empty list, and saying so
  // invites re-adding what is already on it.
  const linesUnread =
    !isLoadingInitial &&
    !hasLines &&
    (linesFailure.offline || !!linesFailure.error);
  const unreadable: UnreadableList | null = permissionsUnread
    ? networkWithheld
      ? 'offline'
      : 'error'
    : linesUnread
    ? linesFailure.offline
      ? 'offline'
      : 'error'
    : null;

  return {
    state: {
      lists,
      listDataWithOwnership: lists.map(withOwnership),
      archivedLists: archivedLists.map(withOwnership),
      currentList,
      currentListDetails,
      currentListId,
      /** The list on screen is completed or archived. */
      inArchive: !!currentList && isInArchive(currentList),

      unpurchasedItems,
      purchasedItems,
      rawUnpurchasedItems,
      rawPurchasedItems,

      isLoadingInitial,
      isTransitioning,
      listsState,
      /**
       * No list is on screen, whatever the reason. Only `listsState` `empty`, a
       * read that succeeded and returned nothing, may offer to create one.
       * A remembered list's lines can land first: they stay up meanwhile.
       */
      hasNoList:
        !isLoadingInitial &&
        listsState !== 'loading' &&
        lists.length === 0 &&
        !currentList,
      /** Why the list on screen can't be shown; null while it can. */
      unreadable,
      permissions,

      totalCountUnpurchased,
      totalCountPurchased,

      hasMoreUnpurchased,
      isLoadingMoreUnpurchased,
      hasMorePurchased,
      isLoadingMorePurchased,

      searchQuery,

      /** Lags the stored preference when turning images OFF; see above. */
      showImages: displayedShowImages,
    },
    actions: {
      setSelectedShoppingListId,
      setSearchQuery,
      removeItem,
      toggleItem,
      recordPurchase,
      refetch: refetchWithImageSync,
      loadMoreUnpurchased,
      loadMorePurchased,
    },
  };
}
