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
import { useTabBarHeight } from '#context/TabBarActionsContext';
import type { LocationFilter } from '#features/pantry/utils/pantryFilters';
import { DEFAULT_PANTRY_SORT } from '#features/pantry/domain/pantrySort';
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
import { usePantryImagePreload } from '#features/pantry/components/usePantryImagePreload';
import { useOverlayBackdropPresence } from '#components/providers/OverlayBackdropProvider';
import { useCommitTracking } from '#hooks/performance/useCommitTracking';
import { useFlashListPerformance } from '#hooks/performance/useFlashListPerformance';
import { RowReflowContext, useRowReflow } from '#hooks/animations/useRowReflow';
import {
  RowPresenceContext,
  useRowPresence,
} from '#hooks/animations/useRowPresence';
import { useDataReferenceTracker } from '#hooks/performance/useDataReferenceTracker';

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
import { PantryEmptyState } from './PantryEmptyState';
import { PantryListSkeletonOverlay } from './PantryListSkeletonOverlay';
import { StockCheckEntry } from './StockCheckEntry';
import { useStockCheckEntry } from './useStockCheckEntry';
import { StockCheckSheet } from '../ui/StockCheckSheet';
import type {
  PantryContentProps,
  PantryContentRef,
} from './pantryDisplay/types';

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
      sortOption = DEFAULT_PANTRY_SORT.option,
      sortDirection = DEFAULT_PANTRY_SORT.direction,
      onSortChange,
      onItemPress,
      onItemEdit,
      onItemDelete,
      onItemConsume,
      onItemWaste,
      onItemRestock,
      onAddItem,
      onRefresh,
      refreshing = false,
      loading = false,
      itemsFailure,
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
    const tabBarHeight = useTabBarHeight();
    const flashListRef = useRef<FlashListRef<PantryListNode>>(null);
    const reflow = useRowReflow(flashListRef, onScrollBeginDrag);

    useImperativeHandle(ref, () => ({
      scrollToTop() {
        requestAnimationFrame(() => {
          flashListRef.current?.scrollToTop({ animated: true });
        });
      },
    }));

    const {
      sortModalVisible,
      openSortModal,
      closeSortModal,
      handleSortSelect,
      sortItems,
    } = usePantrySorting<PantryListNode>({
      sortOption,
      sortDirection,
      onSortChange,
    });

    // Whole to FlashList, never via `useDeferredValue`: an interruptible render
    // throws "not enough layouts" (docs/flashlist-layout-index-race.md).
    // DRAW_DISTANCE bounds the mounted set.
    const sortedItems = sortItems(items);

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
    // fast load is never delayed by presentation smoothing. On every mount a
    // pantry still coming is covered, never empty; a search and no home or
    // pantry show their own.
    const initialSkeletons =
      loading && !searchQuery && !noHomeSelected && !noHomes && !noPantries;
    // Until a server search answers, an empty list is not "no results".
    const showSkeletons = initialSkeletons;

    // Skeletons and rows never show together. A tab switch needs no cover of
    // its own: a tab read before arrives with its rows, one never read with
    // none (`usePantryQueryFilterSwitch.test.ts`).
    const bodyItems = showSkeletons ? [] : sortedItems;
    const isEmpty = bodyItems.length === 0;

    // The ROWS hold still under a sheet, where each write would re-render every
    // mounted cell unseen; the counts above them stay live. Plain state, not a
    // deferred value (the race above).
    const overlayCoversRows = useOverlayBackdropPresence();
    const [heldListData, setHeldListData] = useState(bodyItems);
    if (!overlayCoversRows && heldListData !== bodyItems) {
      setHeldListData(bodyItems);
    }
    const listData = overlayCoversRows ? heldListData : bodyItems;
    const presence = useRowPresence(listData, pantryListKeyExtractor, reflow);

    const itemActions: PantryItemActions = {
      onItemPress,
      onItemEdit,
      // Saved at the tap; the row slides out in its place.
      onItemDelete: onItemDelete
        ? (id: string) => {
            presence.slideOut(id);
            onItemDelete(id);
          }
        : undefined,
      onItemConsume,
      onItemWaste,
      onItemRestock,
    };

    // `hasRealContent` latches `app_fully_drawn_ms` and reads raw
    // `initialSkeletons`: a presentation flag would floor the metric and
    // deadlock the overlay, released by the `hasContentLayout` this arms.
    const perfCallbacks = useFlashListPerformance(flashListRef, {
      componentName: 'PantryContent',
      reportInterval: 10000,
      hasRealContent: !initialSkeletons,
      rowCount: listData.length,
    });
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
    // A read still pending or failed holds no items: its zeros are unknown,
    // not counts.
    const countsKnown = !itemsFailure && !loading;
    const locationOptions = resolvedTabs.map(option => ({
      ...option,
      ...(countsKnown ? { count: locationCounts[option.key] } : undefined),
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
          {
            paddingBottom: getScrollClearancePadding(safeBottom, tabBarHeight),
          },
        ];

    return (
      <PantryActionsProvider actions={itemActions}>
        <View style={styles.container}>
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
                        // Its start stays whole beside the last chip.
                        pulled="end"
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
                <RowPresenceContext.Provider value={presence.presence}>
                  <FlashList<PantryListNode>
                    renderScrollComponent={SwipeAwareScrollComponent}
                    ref={flashListRef}
                    CellRendererComponent={perfCallbacks.CellRendererComponent}
                    testID={pantryTestIDs.list}
                    data={presence.rows}
                    renderItem={renderItem}
                    keyExtractor={pantryListKeyExtractor}
                    drawDistance={DRAW_DISTANCE}
                    maxItemsInRecyclePool={15}
                    extraData={extraData}
                    contentContainerStyle={listContentStyle}
                    showsVerticalScrollIndicator={false}
                    onScroll={scrollHandler}
                    onScrollBeginDrag={presence.onScrollBeginDrag}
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
                      ) : null
                    }
                    ListFooterComponent={
                      !footerVisible ? null : isEmpty ? (
                        <PantryEmptyState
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
                      ) : null
                    }
                    onLoad={perfCallbacks.onLoad}
                    onViewableItemsChanged={
                      perfCallbacks.onViewableItemsChanged
                    }
                    onCommitLayoutEffect={perfCallbacks.onCommitLayoutEffect}
                    maintainVisibleContentPosition={MVCP_DISABLED}
                  />
                </RowPresenceContext.Provider>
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
