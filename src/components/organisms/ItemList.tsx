import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { NativeSyntheticEvent, NativeScrollEvent } from 'react-native';
import { ThemedRefreshControl } from '#components/atoms/themedComponents';
import {
  FlashList,
  type FlashListRef,
  type ListRenderItemInfo,
} from '@shopify/flash-list';
import { SwipeAwareScrollComponent } from '#components/atoms/SwipeAwareScrollComponent';
import type { SwipeAction } from '#components/organisms/SwipeableItem/types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '#components/molecules/EmptyState';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { ItemCard } from './ItemCard';
import type { BadgeContent } from '#components/atoms/Badge';
import type { IconName } from '#components/atoms/Icon';
import { getScrollClearancePadding } from '#constants/layout';
import { useTabBarHeight } from '#context/TabBarActionsContext';
import type { SwipeableRef } from '#components/organisms/SwipeableItem/types';

import { FLASHLIST_DEFAULTS } from '#constants/flashListDefaults';
import { preloadImages } from '#components/atoms/CachedImage';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { StyleSheet } from 'react-native-unistyles';
import { useFlashListPerformance } from '#hooks/performance/useFlashListPerformance';
import { useMeasuredRect } from '#hooks/ui/useMeasuredRect';
import type { TargetRect } from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import { useDataReferenceTracker } from '#hooks/performance/useDataReferenceTracker';
import { executeRefreshWithFinally } from '#utils/finallyHelpers';
import {
  ItemSwipeActionsProvider,
  useItemSwipeActions,
} from '#components/organisms/itemSwipeActionsContext';
import {
  ItemListActionsProvider,
  useItemListActions,
  useItemListFirstRowMeasure,
  useItemListTestIDPrefix,
  type ItemListActions,
} from './ItemListActionsContext';
import { kitTestIDs } from '#components/testIDs';

// Module-scope keyExtractor — zero runtime overhead
const keyExtractor = (item: Item) => item.id;

interface Item {
  id: string;
  title: string;
  /** One line, or stacked lines that come with their `accessibilityLabel`. */
  subtitle: string | React.ReactNode;
  badge?: BadgeContent;
  rightElement?: React.ReactNode;
  /** The row's spoken label, when `rightElement` shows text. */
  accessibilityLabel?: string;
  leftElement?: React.ReactNode;
  imageUrl?: string; // Pass URL as data — renderItem creates CachedImage (avoids JSX in transforms)
  /** A heading drawn above this row: the first row of each section carries its section's. */
  sectionTitle?: string;
}

// Bridge component — reads actions from context, renders ItemCard
const ItemListRenderItemComponent: React.FC<ListRenderItemInfo<Item>> = ({
  item,
  index,
}) => {
  const { onItemPress, onSwipeableWillOpen } = useItemListActions();
  const testIDPrefix = useItemListTestIDPrefix();
  const onFirstRowMeasure = useItemListFirstRowMeasure();
  const { ref, measure } = useMeasuredRect(
    index === 0 ? onFirstRowMeasure : undefined,
  );
  // A derivation, so it comes from its own context and is always the current
  // one — the command bag stabilises behind a ref that publishes too late.
  const itemSwipeActions = useItemSwipeActions();
  const swipe = itemSwipeActions?.(item.id);

  // Render the image from imageUrl data — avoids creating JSX in parent transforms
  const leftElement = item.leftElement ?? (
    <RowThumbnail uri={item.imageUrl} testID={kitTestIDs.itemListPhoto} />
  );

  const card = (
    <ItemCard
      id={item.id}
      title={item.title}
      subtitle={item.subtitle}
      badge={item.badge}
      leftElement={leftElement}
      rightElement={item.rightElement}
      accessibilityLabel={item.accessibilityLabel}
      onPress={() => onItemPress(item.id)}
      leftActions={swipe?.left}
      rightActions={swipe?.right}
      onSwipeableWillOpen={onSwipeableWillOpen}
      measure={{ ref, onLayout: measure }}
      testID={
        testIDPrefix ? kitTestIDs.listItem(testIDPrefix, index) : undefined
      }
    />
  );
  if (!item.sectionTitle) return card;
  return (
    <>
      <SectionHeader variant="overline" style={styles.sectionHeader}>
        {item.sectionTitle}
      </SectionHeader>
      {card}
    </>
  );
};

const ItemListRenderItem = ItemListRenderItemComponent;

// Module-scope renderItem — zero runtime overhead (no compiler tracking/comparison)
const renderItem = (info: ListRenderItemInfo<Item>) => (
  <ItemListRenderItem {...info} />
);

// Module-scope getItemType — a row under a section heading recycles apart from the rest
const getItemType = (item: Item) =>
  item.sectionTitle ? 'sectionStart' : 'item';

// Stable config — prevents scroll jumps during data updates (matches PantryContent & SortableList)
const MVCP_DISABLED = { disabled: true };

interface ItemListProps {
  items: Item[];
  onItemPress: (id: string) => void;
  /** Swipe actions for one row — see `ItemListActions.itemSwipeActions`. */
  itemSwipeActions?: (id: string) => {
    left?: SwipeAction[];
    right?: SwipeAction[];
  };
  /** Called before a row-removing action runs, to prepare the layout animation. */
  onRefresh?: () => Promise<void>;
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
  onEndReached?: () => void;
  onEndReachedThreshold?: number;
  ListHeaderComponent?:
    | React.ComponentType<Record<string, never>>
    | React.ReactElement
    | null;
  ListFooterComponent?:
    | React.ComponentType<Record<string, never>>
    | React.ReactElement
    | null;
  testIDPrefix?: string;
  /** Told where the first row sits, for a spotlight to point at. */
  onFirstRowMeasure?: (rect: TargetRect) => void;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onScrollBeginDrag?: () => void;
  onScrollEndDrag?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onMomentumScrollEnd?: () => void;
  scrollEventThrottle?: number;
  /** When this key changes, scroll resets to top (prevents FlashList v2 blank-cell regression). */
  dataMode?: string;
  emptyState?: {
    icon: IconName;
    title: string;
    description?: string;
    action?: {
      label: string;
      onPress: () => void;
    };
  };
  /**
   * The rows' skeleton, header included, shown until the list's first layout:
   * FlashList holds every row at `opacity: 0` until then while its header
   * already shows, so this repeats the header to put its rows where theirs land.
   */
  cover?: React.ReactNode;
}

export const ItemList: React.FC<ItemListProps> = ({
  items,
  onItemPress,
  itemSwipeActions,
  onRefresh,
  onSwipeableWillOpen,
  onEndReached,
  onEndReachedThreshold = FLASHLIST_DEFAULTS.fullScreen.onEndReachedThreshold,
  ListHeaderComponent,
  ListFooterComponent,
  testIDPrefix,
  onFirstRowMeasure,
  onScroll,
  onScrollBeginDrag,
  onScrollEndDrag,
  onMomentumScrollEnd,
  scrollEventThrottle,
  dataMode,
  emptyState,
  cover,
}) => {
  const [refreshing, setRefreshing] = useState(false);
  const flashListRef = useRef<FlashListRef<Item>>(null);
  const { bottom: safeBottom } = useSafeAreaInsets();
  const tabBarHeight = useTabBarHeight();
  // `items` reaches FlashList as-is, never via `useDeferredValue`: an interrupted
  // deferred render throws "not enough layouts", fatal in release
  // (docs/flashlist-layout-index-race.md).

  // ── Performance instrumentation (matches PantryContent & SortableList) ──
  const perfCallbacks = useFlashListPerformance(flashListRef, {
    componentName: 'ItemList',
    // No loading or placeholder mode here either — see SortableList. An empty
    // `items` reaching this point means the caller supplied no `emptyState`,
    // not that the data has settled, so it does not count as content.
    hasRealContent: items.length > 0,
    rowCount: items.length,
  });
  useDataReferenceTracker(
    items,
    'ItemList.items',
    perfCallbacks.onDataReferenceChange,
  );

  // ── Image preloading — covers all items including paginated appends ──
  useEffect(() => {
    const urls: string[] = [];
    for (const item of items) {
      if (item.imageUrl) urls.push(item.imageUrl);
    }
    if (urls.length > 0) preloadImages(urls);
  }, [items]);

  // Each data mode starts at the top, the first included, so a switch never
  // shows FlashList v2's blank cells.
  useEffect(() => {
    if (dataMode === undefined) return;
    const frame = requestAnimationFrame(() => {
      flashListRef.current?.scrollToOffset({ offset: 0, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [dataMode]);

  // Dynamic content style with proper bottom padding for tab bar
  const contentStyle = {
    paddingBottom: getScrollClearancePadding(safeBottom, tabBarHeight),
  };

  // `flexGrow` lets the empty state fill the viewport rather than sit at the top.
  const emptyContentStyle = { ...contentStyle, flexGrow: 1 };

  // Through the helper, never inline: an `await onRefresh()` between two
  // `setRefreshing` calls strands the spinner when the refresh rejects, which
  // Apollo's `refetch()` does on any network error.
  const handleRefresh = () => {
    if (!onRefresh) return;
    void executeRefreshWithFinally(onRefresh, setRefreshing);
  };

  const refreshControl = onRefresh ? (
    <ThemedRefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
  ) : undefined;

  const actions: ItemListActions = {
    onItemPress,
    onSwipeableWillOpen,
  };

  // The scrollable swaps when the list empties, so a drag in flight never ends
  // and the caller's drag tracking stays on; an empty list is at rest, so say so.
  const isEmpty = items.length === 0 && !!emptyState;
  useEffect(() => {
    if (isEmpty) {
      onMomentumScrollEnd?.();
    }
  }, [isEmpty, onMomentumScrollEnd]);

  if (items.length === 0 && emptyState) {
    return (
      <SwipeAwareScrollComponent
        testID={kitTestIDs.itemList}
        contentContainerStyle={[styles.listContent, emptyContentStyle]}
        onScroll={onScroll}
        onScrollBeginDrag={onScrollBeginDrag}
        onScrollEndDrag={onScrollEndDrag}
        onMomentumScrollEnd={onMomentumScrollEnd}
        scrollEventThrottle={scrollEventThrottle}
        // The default "never" spends a button's first tap dismissing the
        // keyboard; a tap on empty space still dismisses it.
        keyboardShouldPersistTaps="handled"
        refreshControl={refreshControl}
      >
        {!!ListHeaderComponent &&
          (typeof ListHeaderComponent === 'function' ? (
            <ListHeaderComponent />
          ) : (
            ListHeaderComponent
          ))}
        <EmptyState {...emptyState} />
      </SwipeAwareScrollComponent>
    );
  }

  return (
    <ItemListActionsProvider
      actions={actions}
      testIDPrefix={testIDPrefix}
      // FlashList moves its rows until its first layout is done.
      onFirstRowMeasure={
        perfCallbacks.hasContentLayout ? onFirstRowMeasure : undefined
      }
    >
      <ItemSwipeActionsProvider value={itemSwipeActions}>
        <View style={styles.host}>
          {/* An earlier sibling with no zIndex, so the rows paint over it the
                instant they turn opaque. */}
          {cover && !perfCallbacks.hasContentLayout ? (
            <View
              style={styles.cover}
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {cover}
            </View>
          ) : null}
          <FlashList
            testID={kitTestIDs.itemList}
            renderScrollComponent={SwipeAwareScrollComponent}
            ref={flashListRef}
            data={items}
            keyExtractor={keyExtractor}
            getItemType={getItemType}
            CellRendererComponent={perfCallbacks.CellRendererComponent}
            contentContainerStyle={[styles.listContent, contentStyle]}
            showsVerticalScrollIndicator={false}
            onScroll={onScroll}
            onScrollBeginDrag={onScrollBeginDrag}
            onScrollEndDrag={onScrollEndDrag}
            onMomentumScrollEnd={onMomentumScrollEnd}
            scrollEventThrottle={scrollEventThrottle}
            // The default "never" spends a button's first tap dismissing the
            // keyboard; a tap on empty space still dismisses it.
            keyboardShouldPersistTaps="handled"
            refreshControl={refreshControl}
            renderItem={renderItem}
            drawDistance={FLASHLIST_DEFAULTS.fullScreen.drawDistance}
            maintainVisibleContentPosition={MVCP_DISABLED}
            onLoad={perfCallbacks.onLoad}
            onCommitLayoutEffect={perfCallbacks.onCommitLayoutEffect}
            onViewableItemsChanged={perfCallbacks.onViewableItemsChanged}
            onEndReached={onEndReached}
            onEndReachedThreshold={onEndReachedThreshold}
            ListHeaderComponent={
              ListHeaderComponent ? (
                typeof ListHeaderComponent === 'function' ? (
                  <ListHeaderComponent />
                ) : (
                  ListHeaderComponent
                )
              ) : null
            }
            ListFooterComponent={
              ListFooterComponent ? (
                typeof ListFooterComponent === 'function' ? (
                  <ListFooterComponent />
                ) : (
                  ListFooterComponent
                )
              ) : null
            }
          />
        </View>
      </ItemSwipeActionsProvider>
    </ItemListActionsProvider>
  );
};

const styles = StyleSheet.create(theme => ({
  host: {
    flex: 1,
  },
  cover: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.colors.background,
  },
  listContent: {
    paddingHorizontal: theme.layout.pageGutter,
  },
  sectionHeader: {
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.sm,
  },
}));
