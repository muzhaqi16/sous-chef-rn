import { pantryTestIDs } from '#features/pantry/testIDs';
import React, { useEffect, useRef, useState, useImperativeHandle } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { SwipeAwareScrollComponent } from '#components/atoms/SwipeAwareScrollComponent';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet } from 'react-native-unistyles';
import { ThemedRefreshControl } from '#components/atoms/themedComponents';
import { getScrollClearancePadding } from '#constants/layout';
import type { LocationFilter } from '#features/pantry/utils/pantryFilters';
import { PREFERENCE_DEFAULTS } from '#store/slices/preferenceTypes';
import { SearchBar } from '#components/molecules/SearchBar';
import { ChipScrollRow } from '#components/molecules/ChipScrollRow';
import { IconButton } from '#components/atoms/IconButton';
import { kitTestIDs } from '#components/testIDs';
import { ListWithControls } from '#components/templates/ListWithControls';
import { PantrySortModal, sortOptionLabelKey } from './PantrySortModal';
import {
  PantryActionsProvider,
  type PantryItemActions,
} from './PantryActionsContext';
import { usePantrySorting } from './hooks/usePantrySorting';
import { PaginationFooter } from '#components/atoms/PaginationFooter';
import { PantryItemSkeleton } from '#features/pantry/components/skeletons/PantryItemSkeleton';
import { usePantryImagePreload } from '#features/pantry/components/usePantryImagePreload';
import { useOverlayBackdropPresence } from '#components/providers/OverlayBackdropProvider';
import { useCommitTracking } from '#hooks/performance/useCommitTracking';
import { useFlashListPerformance } from '#hooks/performance/useFlashListPerformance';
import { RowReflowContext, useRowReflow } from '#hooks/animations/useRowReflow';
import { useDataReferenceTracker } from '#hooks/performance/useDataReferenceTracker';
import { FLASHLIST_DEFAULTS } from '#constants/flashListDefaults';

import {
  DRAW_DISTANCE,
  MVCP_DISABLED,
  getDefaultPantryTabs,
} from './pantryDisplay/constants';
import {
  renderItem,
  pantryListKeyExtractor,
  type PantryListNode,
} from './pantryDisplay/renderItem';
import { PartialDataNote } from '#components/molecules/PartialDataNote';
import { PantryEmptyState } from './PantryEmptyState';
import { PantryListSkeletonOverlay } from './PantryListSkeletonOverlay';
import { StockCheckEntry } from './StockCheckEntry';
import { useStockCheckEntry } from './useStockCheckEntry';
import { StockCheckSheet } from '../ui/StockCheckSheet';
import type {
  PantryContentProps,
  PantryContentRef,
} from './pantryDisplay/types';

// Survives unmount/remount (stack navigation) so a return visit skips the
// skeletons; resets on app restart.
let hasEverShownContent = false;

export const PantryContent = React.forwardRef<
  PantryContentRef,
  PantryContentProps
>(
  (
    {
      items,
      locationFilter,
      onLocationFilterChange,
      locationCounts,
      tabs,
      onAddLocation,
      searchQuery,
      onSearchChange,
      initialSortOption = PREFERENCE_DEFAULTS.pantrySortOption,
      initialSortDirection = PREFERENCE_DEFAULTS.pantrySortDirection,
      onSortChange,
      useServerSort = false,
      onItemPress,
      onItemEdit,
      onItemDelete,
      onItemConsume,
      onItemWaste,
      onItemRestock,
      totalCount,
      onAddItem,
      hasMore = false,
      mayHoldMore = false,
      isLoadingMore = false,
      onRefresh,
      onEndReached,
      refreshing = false,
      loading = false,
      itemsFailure,
      searching = false,
      noHomeSelected,
      noHomes,
      noPantries,
      pantriesHidden,
      onSelectHome,
      onCreatePantry,
      scrollHandler,
      onScrollBeginDrag,
      onScrollEndDrag,
      onMomentumScrollEnd,
    },
    ref,
  ) => {
    useCommitTracking('PantryContent');
    const { t } = useTranslation();
    const { bottom: safeBottom } = useSafeAreaInsets();
    const flashListRef = useRef<FlashListRef<PantryListNode>>(null);
    const reflow = useRowReflow(flashListRef, onScrollBeginDrag);

    useImperativeHandle(ref, () => ({
      scrollToTop() {
        requestAnimationFrame(() => {
          flashListRef.current?.scrollToTop({ animated: true });
        });
      },
    }));

    const hasShownContent =
      hasEverShownContent || (!loading && items.length > 0);

    useEffect(() => {
      if (hasShownContent) {
        hasEverShownContent = true;
      }
    }, [hasShownContent]);

    // Stats-backed: `pantry.stats` survives when `itemsConnection` reads empty
    // (dangling edge refs, offline cold start), where its `totalCount` is 0 —
    // so the connection's own count can't be the wait signal.
    const expectedCount = locationCounts[locationFilter] ?? totalCount ?? 0;

    // Expected but not arrived. Only while `loading`: a settled list is
    // authoritative, so stale stats cannot hold an emptied tab off its empty
    // state. Search and no-home/no-pantry show their own.
    const awaitingItems =
      loading &&
      items.length === 0 &&
      expectedCount > 0 &&
      !searchQuery &&
      !noHomeSelected &&
      !noHomes &&
      !noPantries;

    const {
      sortOption,
      sortDirection,
      sortModalVisible,
      openSortModal,
      closeSortModal,
      handleSortSelect,
      sortItems,
    } = usePantrySorting<PantryListNode>({
      initialSortOption,
      initialSortDirection,
      onSortChange,
    });

    const itemActions: PantryItemActions = {
      onItemPress,
      onItemEdit,
      onItemDelete: onItemDelete
        ? (id: string) => {
            reflow.removeRow(() => onItemDelete(id));
          }
        : undefined,
      onItemConsume,
      onItemWaste,
      onItemRestock,
    };

    // Whole to FlashList, never via `useDeferredValue`: an interruptible render
    // throws "not enough layouts" (docs/flashlist-layout-index-race.md).
    // DRAW_DISTANCE bounds the mounted set.
    const sortedItems = useServerSort ? items : sortItems(items);

    // A new tab or sort shows other rows or another order, so a kept offset
    // would land on an arbitrary slice: the list starts again at its top.
    useEffect(() => {
      const handle = requestAnimationFrame(() => {
        flashListRef.current?.scrollToOffset({ offset: 0, animated: false });
      });
      return () => cancelAnimationFrame(handle);
    }, [locationFilter, sortOption, sortDirection]);

    // Gated on the UN-SMOOTHED loading signal: items reach FlashList the moment
    // they exist, and the anti-flash minimum lives on the overlay instead, so a
    // fast load is never delayed by presentation smoothing.
    const initialSkeletons = awaitingItems || (!hasShownContent && loading);
    // Until a server search answers, an empty list is not "no results".
    const searchSkeletons = searching && items.length === 0;
    const showSkeletons = initialSkeletons || searchSkeletons;

    // Skeletons and rows never show together. A tab switch needs no cover of
    // its own: a tab read before arrives with its rows, one never read with
    // none (`usePantryQueryFilterSwitch.test.ts`).
    const bodyItems = showSkeletons ? [] : sortedItems;
    const nextListData = bodyItems;
    const isEmpty = bodyItems.length === 0;

    // The ROWS hold still under a sheet, where each write would re-render every
    // mounted cell unseen; the header reads `bodyItems`/`stats`, so counts stay
    // live. Plain state, not a deferred value (the race above).
    const overlayCoversRows = useOverlayBackdropPresence();
    const [heldListData, setHeldListData] = useState(nextListData);
    if (!overlayCoversRows && heldListData !== nextListData) {
      setHeldListData(nextListData);
    }
    const listData = overlayCoversRows ? heldListData : nextListData;

    // `hasRealContent` latches `app_fully_drawn_ms` and reads raw
    // `initialSkeletons`: a presentation flag would floor the metric and
    // deadlock the overlay, released by the `hasContentLayout` this arms.
    const perfCallbacks = useFlashListPerformance(flashListRef, {
      componentName: 'PantryContent',
      reportInterval: 10000,
      hasRealContent: !initialSkeletons,
      rowCount: listData.length,
    });
    // FlashList re-renders EVERY mounted cell when this prop's identity changes,
    // so it must never change: the live handler (which flips to `undefined` as
    // `hasMore` changes) is read from a ref at call time, never during render.
    const onEndReachedRef = useRef(onEndReached);
    useEffect(() => {
      onEndReachedRef.current = onEndReached;
    }, [onEndReached]);
    const handleEndReached = () => {
      onEndReachedRef.current?.();
    };

    useDataReferenceTracker(
      items,
      'PantryContent.items',
      perfCallbacks.onDataReferenceChange,
    );

    // FlashList hides every cell until its first layout, so this cover renders
    // from the list's FIRST commit and releases on `hasContentLayout`
    // (`rowCount` when empty). The exit fade is the anti-flash smoothing.
    const overlayVisible = initialSkeletons || !perfCallbacks.hasContentLayout;

    // The footer renders NOTHING while the overlay is up: it would paint over
    // the overlay, its skeleton rows as a second offset set of shimmer and its
    // empty state as "empty" over a loading list.
    const footerVisible = !overlayVisible;

    // The stock check heads the list and scrolls with it. It covers the whole
    // pantry, so a narrowed list leaves it out, and like the footer it waits
    // for the overlay, whose first skeleton row it would cover.
    const stockCheck = useStockCheckEntry();
    const stockCheckShown =
      stockCheck.count > 0 &&
      locationFilter === 'all' &&
      !searchQuery &&
      !overlayVisible;

    useDataReferenceTracker(
      sortedItems,
      'PantryContent.sortedItems',
      perfCallbacks.onDataReferenceChange,
    );

    usePantryImagePreload(sortedItems);

    const resolvedTabs = tabs ?? getDefaultPantryTabs(t);
    // A failed read holds no items: its zeros are unknown, not counts.
    const locationOptions = resolvedTabs.map(option => ({
      ...option,
      ...(itemsFailure ? undefined : { count: locationCounts[option.key] }),
      testID: kitTestIDs.filterTab(pantryTestIDs.locationTabPrefix, option.key),
    }));

    // `locationFilter` is deliberately absent: no item cell renders anything
    // derived from it, and including it re-renders every mounted cell on a tab
    // change.
    const extraData = `${sortOption}-${sortDirection}`;

    const listContentStyle = isEmpty
      ? styles.listContentEmpty
      : [
          styles.listContent,
          { paddingBottom: getScrollClearancePadding(safeBottom) },
        ];

    return (
      <PantryActionsProvider actions={itemActions}>
        <View style={styles.container}>
          {/* Above the list, not inside it: the spinner drops from the list's
              top, as on every other tab. */}
          <ListWithControls
            controls={
              <>
                <SearchBar
                  value={searchQuery}
                  onChangeText={onSearchChange}
                  placeholder={t('pantryScreen.searchPlaceholder')}
                  testID={pantryTestIDs.searchInput}
                  accessory={{
                    icon: 'sort',
                    onPress: openSortModal,
                    accessibilityLabel: t('pantryScreen.sortedBy', {
                      field: t(sortOptionLabelKey(sortOption)),
                    }),
                    testID: pantryTestIDs.sortButton,
                  }}
                />
                <ChipScrollRow<LocationFilter>
                  options={locationOptions}
                  selected={locationFilter}
                  onSelect={onLocationFilterChange}
                  edgeFadeColor="background"
                  trailing={
                    onAddLocation ? (
                      <IconButton
                        name="add"
                        tone="primary"
                        onPress={onAddLocation}
                        accessibilityLabel={t('labels.addLocation')}
                        testID={kitTestIDs.filterTabAction(
                          pantryTestIDs.locationTabPrefix,
                        )}
                      />
                    ) : undefined
                  }
                />
              </>
            }
          >
            <View style={styles.listHost}>
              {/* An earlier sibling with no zIndex, so cells paint over it the
                instant they turn opaque. */}
              {overlayVisible ? (
                <PantryListSkeletonOverlay style={styles.overlayInset} />
              ) : null}
              <RowReflowContext.Provider value={reflow.reflowing}>
                <FlashList<PantryListNode>
                  renderScrollComponent={SwipeAwareScrollComponent}
                  ref={flashListRef}
                  CellRendererComponent={perfCallbacks.CellRendererComponent}
                  testID={pantryTestIDs.list}
                  data={listData}
                  renderItem={renderItem}
                  keyExtractor={pantryListKeyExtractor}
                  drawDistance={DRAW_DISTANCE}
                  maxItemsInRecyclePool={15}
                  extraData={extraData}
                  contentContainerStyle={listContentStyle}
                  showsVerticalScrollIndicator={false}
                  onScroll={scrollHandler}
                  onScrollBeginDrag={reflow.onScrollBeginDrag}
                  onScrollEndDrag={onScrollEndDrag}
                  onMomentumScrollEnd={onMomentumScrollEnd}
                  scrollEventThrottle={16}
                  refreshControl={
                    onRefresh ? (
                      <ThemedRefreshControl
                        testID={pantryTestIDs.refreshControl}
                        refreshing={refreshing}
                        onRefresh={onRefresh}
                      />
                    ) : undefined
                  }
                  ListHeaderComponentStyle={styles.listHeader}
                  ListHeaderComponent={
                    stockCheckShown ? (
                      <StockCheckEntry
                        count={stockCheck.count}
                        onPress={stockCheck.openSheet}
                        onNotNow={stockCheck.notNow}
                      />
                    ) : mayHoldMore &&
                      !isEmpty &&
                      onRefresh &&
                      (locationFilter !== 'all' || searchQuery) ? (
                      <PartialDataNote
                        onRetry={onRefresh}
                        testID={pantryTestIDs.listPartial}
                      />
                    ) : null
                  }
                  ListFooterComponent={
                    !footerVisible ? null : isEmpty ? (
                      <PantryEmptyState
                        mayHoldMore={mayHoldMore}
                        onRetryHeld={onRefresh}
                        showSkeletons={showSkeletons}
                        searchQuery={searchQuery}
                        itemCount={items.length}
                        locationFilter={locationFilter}
                        tabs={resolvedTabs}
                        onAddItem={onAddItem}
                        noHomeSelected={noHomeSelected}
                        noHomes={noHomes}
                        noPantries={noPantries}
                        pantriesHidden={pantriesHidden}
                        onSelectHome={onSelectHome}
                        onCreatePantry={onCreatePantry}
                        overallItemCount={locationCounts.all ?? 0}
                        failure={itemsFailure}
                      />
                    ) : (
                      <PaginationFooter
                        hasMore={hasMore}
                        isFetchingMore={isLoadingMore}
                        itemCount={bodyItems.length}
                        SkeletonComponent={PantryItemSkeleton}
                        skeletonCount={3}
                      />
                    )
                  }
                  onEndReached={handleEndReached}
                  onEndReachedThreshold={
                    FLASHLIST_DEFAULTS.analyticsHeavyFullScreen
                      .onEndReachedThreshold
                  }
                  onLoad={perfCallbacks.onLoad}
                  onViewableItemsChanged={perfCallbacks.onViewableItemsChanged}
                  onCommitLayoutEffect={perfCallbacks.onCommitLayoutEffect}
                  maintainVisibleContentPosition={MVCP_DISABLED}
                />
              </RowReflowContext.Provider>
            </View>
          </ListWithControls>

          {stockCheck.sheet ? <StockCheckSheet {...stockCheck.sheet} /> : null}
          <PantrySortModal
            visible={sortModalVisible}
            sortOption={sortOption}
            sortDirection={sortDirection}
            onSelect={handleSortSelect}
            onClose={closeSortModal}
          />
        </View>
      </PantryActionsProvider>
    );
  },
);

const styles = StyleSheet.create(theme => ({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  listHost: {
    flex: 1,
  },
  // Its rows sit where the list's content puts the real ones.
  overlayInset: {
    paddingHorizontal: theme.layout.pageGutter,
  },
  listHeader: {
    paddingBottom: theme.layout.stackGap,
  },
  // No lead-in: the controls above hold the gap to the rows.
  listContent: {
    paddingHorizontal: theme.layout.pageGutter,
  },
  listContentEmpty: {
    // The same insets as the populated list: this container owns them, so
    // zeroing the gutter here puts the empty state flush against the screen edge.
    paddingHorizontal: theme.layout.pageGutter,
    flexGrow: 1,
  },
}));
