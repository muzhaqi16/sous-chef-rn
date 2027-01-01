import React, { useRef } from 'react';
import { View, Dimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useSwipeableCoordinator } from '#hooks/ui/useSwipeableCoordinator';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import {
  FlashList,
  type FlashListRef,
  type ListRenderItemInfo,
} from '@shopify/flash-list';
import { SwipeAwareScrollComponent } from '#components/atoms/SwipeAwareScrollComponent';
import { ThemedRefreshControl } from '#components/atoms/themedComponents';
import type { SortableShoppingListProps } from './types';
import {
  isAisleHeader,
  type ShoppingListEntry,
} from '#features/shoppingList/domain/listRow';
import { SwipeableListItem } from './SortableItem';
import { AisleHeader } from './AisleHeader';
import { ItemSwipeActionsProvider } from '#components/organisms/itemSwipeActionsContext';
import {
  SortableListActionsProvider,
  type SortableListActions,
  type SortableListPermissions,
} from './SortableListActionsContext';
import {
  SortableListThemeContext,
  ShoppingListRowOptionsContext,
  type SortableListThemeColors,
  type ShoppingListRowOptions,
} from './SortableListThemeContext';
import { getScrollClearancePadding } from '#constants/layout';
import { useTabBarHeight } from '#context/TabBarActionsContext';
import { useRestoreRefusal } from '#features/shoppingList/hooks/useAddRefusal';
import { useShoppingListItemPermissions } from '#features/shoppingList/context/ShoppingListPermissionsContext';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { useCommitTracking } from '#hooks/performance/useCommitTracking';
import { useFlashListPerformance } from '#hooks/performance/useFlashListPerformance';
import { RowReflowContext, useRowReflow } from '#hooks/animations/useRowReflow';
import {
  RowPresenceContext,
  useRowPresence,
} from '#hooks/animations/useRowPresence';
import { PresenceRow } from '#components/atoms/PresenceRow';
import { useDataReferenceTracker } from '#hooks/performance/useDataReferenceTracker';
import {
  FLASHLIST_DEFAULTS,
  MVCP_DISABLED,
} from '#constants/flashListDefaults';

// 2× viewport. A tab goes to FlashList whole, so this alone bounds how many
// rows mount. Read pantryDisplay/constants.ts DRAW_DISTANCE before changing it.
const DRAW_DISTANCE = Math.round(Dimensions.get('window').height * 2);

const keyExtractor = (entry: ShoppingListEntry) => entry.id;
// A line and an aisle heading are different cells, so each has its own pool.
const getItemType = (entry: ShoppingListEntry) =>
  isAisleHeader(entry) ? 'aisle' : 'item';
// FlashList v2 can transiently pass an undefined item while recycling cells
// through a data swap or a layout-animation render, whatever its type says.
type RecycledRenderItemInfo = Omit<
  ListRenderItemInfo<ShoppingListEntry>,
  'item'
> & { item: ShoppingListEntry | undefined };
const renderItem = ({ item, ...info }: RecycledRenderItemInfo) => {
  if (!item) return null;
  return (
    <PresenceRow rowKey={item.id}>
      {isAisleHeader(item) ? (
        <AisleHeader aisle={item} />
      ) : (
        <SwipeableListItem {...info} item={item} />
      )}
    </PresenceRow>
  );
};
const SortableShoppingListComponent: React.FC<SortableShoppingListProps> = ({
  items,
  onItemPress,
  itemSwipeActions,
  onTogglePurchase,
  onMoveToPantry,
  onQuantityPress,
  disabled = false,
  ListHeaderComponent,
  ListFooterComponent,
  onSwipeableWillOpen: externalOnSwipeableWillOpen,
  onSwipeableClose: externalOnSwipeableClose,
  onRefresh,
  refreshing = false,
  onEndReached,
  onEndReachedThreshold = FLASHLIST_DEFAULTS.fullScreen.onEndReachedThreshold,
  ListEmptyComponent,
  showImages = true,
  onScroll,
  onScrollBeginDrag,
  onScrollEndDrag,
  onMomentumScrollEnd,
  scrollEventThrottle,
  onFirstContentLayout,
  perfName = 'SortableShoppingList',
}) => {
  const listPermissions = useShoppingListItemPermissions();
  useCommitTracking(perfName);
  const flashListRef = useRef<FlashListRef<ShoppingListEntry>>(null);
  const reflow = useRowReflow(flashListRef, onScrollBeginDrag);
  const presence = useRowPresence(items, keyExtractor, reflow);

  const perfCallbacks = useFlashListPerformance(flashListRef, {
    componentName: perfName,
    reportInterval: 10000,
    // The list has no placeholder mode, so having rows is its only honest
    // content signal: an empty list emits no `app_fully_drawn_ms` at all.
    hasRealContent: items.length > 0,
    rowCount: items.length,
    onFirstContentLayout,
  });
  useDataReferenceTracker(
    items,
    `${perfName}.items`,
    perfCallbacks.onDataReferenceChange,
  );

  // One theme subscription for the whole list, shared to rows via context
  // instead of N per-row subscriptions.
  const { theme } = useUnistyles();
  const themeColors: SortableListThemeColors = {
    primary: theme.colors.primary,
    textPrimary: theme.colors.textPrimary,
    textSecondary: theme.colors.textSecondary,
    surfaceVariant: theme.colors.surfaceVariant,
    surface: theme.colors.surface,
    border: theme.colors.border,
  };

  const insets = useSafeAreaInsets();
  const tabBarHeight = useTabBarHeight();

  const internalCoordinator = useSwipeableCoordinator();
  const handleSwipeableWillOpen =
    externalOnSwipeableWillOpen ?? internalCoordinator.handleSwipeableWillOpen;
  const handleSwipeableClose =
    externalOnSwipeableClose ?? internalCoordinator.handleSwipeableClose;

  const actions: SortableListActions = {
    onItemPress,
    // Each runs at the tap, and the row slides out in its place.
    onRemoveRow: (id, commit) => {
      presence.slideOut(id);
      commit();
    },
    onTogglePurchase: onTogglePurchase
      ? (id: string, opts?: { withDetails?: boolean }) => {
          // A long-press leaves the row in place; only the plain toggle moves
          // it to the other tab, back the way a tick reads.
          if (!opts?.withDetails) presence.slideOut(id, -1);
          onTogglePurchase(id, opts);
        }
      : undefined,
    onMoveToPantry,
    onQuantityPress,
    onSwipeableWillOpen: handleSwipeableWillOpen,
    onSwipeableClose: handleSwipeableClose,
  };

  const permissions: SortableListPermissions = {
    canEditItems: listPermissions.canEditItems,
    canMarkPurchased: listPermissions.canMarkPurchased,
    canPutAway: listPermissions.canPutAway,
    tickRefusal: useRestoreRefusal(listPermissions, 'canMarkPurchased'),
    amountRefusal: useRestoreRefusal(listPermissions, 'canEditItems'),
    disabled,
  };

  const contentContainerStyle = {
    paddingBottom: getScrollClearancePadding(insets.bottom, tabBarHeight),
    flexGrow: 1,
  };

  const readingSystem = useReadingSystem();
  const showPrices = useBudgetAndPricesEnabled();
  const rowOptions: ShoppingListRowOptions = {
    showImages,
    readingSystem,
    showPrices,
  };

  return (
    <SortableListThemeContext.Provider value={themeColors}>
      <ShoppingListRowOptionsContext.Provider value={rowOptions}>
        <SortableListActionsProvider
          actions={actions}
          permissions={permissions}
        >
          {/* A value, not a ref: rows read the current one as they render. */}
          <ItemSwipeActionsProvider value={itemSwipeActions}>
            <View style={styles.container}>
              <RowReflowContext.Provider value={reflow.reflowing}>
                <RowPresenceContext.Provider value={presence.presence}>
                  <FlashList<ShoppingListEntry>
                    testID={shoppingListTestIDs.linesList}
                    renderScrollComponent={SwipeAwareScrollComponent}
                    ref={flashListRef}
                    CellRendererComponent={perfCallbacks.CellRendererComponent}
                    data={presence.rows}
                    extraData={`${disabled}-${listPermissions.canRemoveItems}-${listPermissions.canEditItems}-${listPermissions.canMarkPurchased}-${listPermissions.inArchive}`}
                    keyExtractor={keyExtractor}
                    getItemType={getItemType}
                    renderItem={renderItem}
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={[
                      styles.listContent,
                      contentContainerStyle,
                    ]}
                    ListHeaderComponent={ListHeaderComponent ?? undefined}
                    ListHeaderComponentStyle={styles.listHeader}
                    ListFooterComponent={ListFooterComponent ?? undefined}
                    ListEmptyComponent={ListEmptyComponent ?? undefined}
                    onEndReached={onEndReached}
                    onEndReachedThreshold={onEndReachedThreshold}
                    onLoad={perfCallbacks.onLoad}
                    onViewableItemsChanged={
                      perfCallbacks.onViewableItemsChanged
                    }
                    onCommitLayoutEffect={perfCallbacks.onCommitLayoutEffect}
                    drawDistance={DRAW_DISTANCE}
                    maxItemsInRecyclePool={
                      FLASHLIST_DEFAULTS.fullScreen.maxItemsInRecyclePool
                    }
                    onScroll={onScroll}
                    onScrollBeginDrag={presence.onScrollBeginDrag}
                    onScrollEndDrag={onScrollEndDrag}
                    onMomentumScrollEnd={onMomentumScrollEnd}
                    scrollEventThrottle={scrollEventThrottle}
                    // An explicit RNGH control: given a bare `onRefresh`, FlashList
                    // builds RN's RefreshControl, which drops RNGH's `block` gesture
                    // and leaves the indicator hanging mid-list.
                    refreshControl={
                      onRefresh ? (
                        <ThemedRefreshControl
                          refreshing={refreshing}
                          onRefresh={onRefresh}
                        />
                      ) : undefined
                    }
                    maintainVisibleContentPosition={MVCP_DISABLED}
                  />
                </RowPresenceContext.Provider>
              </RowReflowContext.Provider>
            </View>
          </ItemSwipeActionsProvider>
        </SortableListActionsProvider>
      </ShoppingListRowOptionsContext.Provider>
    </SortableListThemeContext.Provider>
  );
};

const styles = StyleSheet.create(theme => ({
  // No lead-in: it sits under `ListWithControls`, whose controls hold the gap.
  listContent: {
    paddingHorizontal: theme.layout.pageGutter,
  },
  listHeader: {
    paddingBottom: theme.layout.stackGap,
  },
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
}));

export const SortableShoppingList = SortableShoppingListComponent;
