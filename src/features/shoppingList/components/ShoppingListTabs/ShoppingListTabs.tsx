import React, { useEffect, useEffectEvent, useState } from 'react';
import {
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { ThemedRefreshControl } from '#components/atoms/themedComponents';
import { useTranslation } from '#i18n';
import { SwipeAwareScrollComponent } from '#components/atoms/SwipeAwareScrollComponent';
import { alertService } from '#services/alertService';
import { TabView, type Route } from 'react-native-tab-view';
import { FilterTabBar } from './FilterTabBar';
import { useRestoreRefusal } from '#features/shoppingList/hooks/useAddRefusal';
import { useShoppingListItemPermissions } from '#features/shoppingList/context/ShoppingListPermissionsContext';
import type { TabBarAction } from './FilterTabBar';
import { ShoppingTab } from './ShoppingTab';
import { PurchasedTab } from './PurchasedTab';
import {
  EmptyState,
  type EmptyStateProps,
} from '#components/molecules/EmptyState';
import type { ShoppingListRowItem } from '#features/shoppingList/domain/listRow';
import type { SwipeableRef } from '#components/organisms/SwipeableItem/types';
import { ItemSwipeActionsProvider } from '#components/organisms/itemSwipeActionsContext';
import type { ItemSwipeActionsFactory } from '#components/organisms/SwipeableItem/types';
import {
  ShoppingListTabsActionsProvider,
  type ShoppingListTabsActions,
} from './ShoppingListTabsActionsContext';
import {
  ShoppingListDataProvider,
  type ShoppingListTabData,
} from './ShoppingListDataContext';
import { useFirstShopTourContext } from '#features/shoppingList/context/FirstShopTourContext';
import { usePageColumn } from '#hooks/ui/usePageColumn';
import { useFinishedAnnouncement } from '#features/shoppingList/hooks/useFinishedAnnouncement';
import { StyleSheet } from 'react-native-unistyles';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { ListWithControls } from '#components/templates/ListWithControls';
import { Button } from '#components/molecules/Button';
import { Text } from '#components/atoms/Text';

type ShoppingListTabId = 'shopping' | 'purchased';

interface TabRoute extends Route {
  key: ShoppingListTabId;
  title: string;
}

interface ShoppingListTabsProps {
  listId?: string;
  /** False while another screen covers this one, which stays mounted. */
  isScreenFocused?: boolean;
  /** Controls above the tabs, such as the list's search; fixed with them. */
  leadingControls?: React.ReactNode;
  items?: ShoppingListRowItem[];
  // Pre-filtered upstream so the references stay stable; filtering here would
  // hand FlashList a new array every render.
  unpurchasedItems?: ShoppingListRowItem[];
  purchasedItems?: ShoppingListRowItem[];
  showImages?: boolean;
  // From GraphQL, not array length, so the badges survive pagination.
  totalCountUnpurchased?: number;
  totalCountPurchased?: number;
  onItemPress: (id: string) => void;
  itemSwipeActions?: ItemSwipeActionsFactory;
  onTogglePurchase?: (id: string, opts?: { withDetails?: boolean }) => void;
  onMoveToPantry?: (id: string) => void;
  onQuantityPress?: (id: string) => void;
  onRefresh?: () => void | Promise<void>;
  refreshing?: boolean;
  loading?: boolean;
  disabled?: boolean;
  emptyState?: EmptyStateProps;
  /** Removes the lines the person agreed to clear, by id. */
  onClearLines?: (lineIds: readonly string[]) => Promise<void>;
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
  onSwipeableClose?: () => void;
  onCloseAllSwipeables?: () => void;
  onEndReachedUnpurchased?: () => void;
  hasMoreUnpurchased?: boolean;
  isLoadingMoreUnpurchased?: boolean;
  onEndReachedPurchased?: () => void;
  hasMorePurchased?: boolean;
  isLoadingMorePurchased?: boolean;
  /** Drives the skeletons shown while switching lists. */
  isTransitioning?: boolean;
  onBatchMoveToPantry?: () => void;
  batchMoveToPantryLoading?: boolean;
  /** The bought lines a move sends: the whole list's, whatever the search shows. */
  toPutAwayCount?: number;
  /** What heads what is to buy, and scrolls with it. */
  toBuyHeader?: React.ReactElement | null;
  /** The last row of what is to buy, after its items. */
  toBuyFooter?: React.ReactElement | null;
  searchQuery?: string;
  // Collapsible scroll handlers — threaded to FlashList via data context.
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onScrollBeginDrag?: () => void;
  onScrollEndDrag?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onMomentumScrollEnd?: () => void;
  scrollEventThrottle?: number;
}

// Stable tab key list for index lookups (titles come from i18n at render time).
const ROUTE_KEYS: ShoppingListTabId[] = ['shopping', 'purchased'];

// Module-level renderScene — data-free so TabView never re-calls it on data changes.
// Each tab reads its data from ShoppingListDataContext instead of props.
const renderSceneDataFree = ({ route }: { route: TabRoute }) => {
  switch (route.key) {
    case 'shopping':
      return <ShoppingTab />;
    case 'purchased':
      return <PurchasedTab />;
    default:
      return null;
  }
};

// The tab bar is a control above the pages (`ListWithControls`).
const noTabBar = () => null;

const ShoppingListTabs: React.FC<ShoppingListTabsProps> = ({
  listId,
  isScreenFocused = true,
  leadingControls,
  items,
  unpurchasedItems: preFilteredUnpurchased,
  purchasedItems: preFilteredPurchased,
  totalCountUnpurchased,
  totalCountPurchased,
  onItemPress,
  itemSwipeActions,
  onTogglePurchase,
  onMoveToPantry,
  onQuantityPress,
  onRefresh,
  refreshing,
  loading,
  disabled,
  emptyState,
  onClearLines,
  onSwipeableWillOpen,
  onSwipeableClose,
  onCloseAllSwipeables,
  onEndReachedUnpurchased,
  hasMoreUnpurchased,
  isLoadingMoreUnpurchased,
  onEndReachedPurchased,
  hasMorePurchased,
  isLoadingMorePurchased,
  isTransitioning = false,
  onBatchMoveToPantry,
  batchMoveToPantryLoading = false,
  toPutAwayCount = 0,
  searchQuery,
  onScroll,
  onScrollBeginDrag,
  onScrollEndDrag,
  onMomentumScrollEnd,
  scrollEventThrottle,
  toBuyHeader,
  toBuyFooter,
  showImages,
}) => {
  const { t } = useTranslation('shoppingList');
  const permissions = useShoppingListItemPermissions();
  const { width: pageWidth } = usePageColumn();
  const tour = useFirstShopTourContext();
  const tabForGuide = tour?.tabForGuide ?? null;

  const routes: TabRoute[] = [
    { key: 'shopping', title: t('shoppingListScreen.tabShopping') },
    { key: 'purchased', title: t('shoppingListScreen.tabPurchased') },
  ];

  const [index, setIndex] = useState(0);
  /** Which scene the finger can actually reach — `swipeEnabled` is off. */
  const shoppingTabActive = index === 0;

  // Filtering here is the fallback; pre-filtered props keep stable references.
  const unpurchasedItems =
    preFilteredUnpurchased ?? items?.filter(item => !item.isPurchased) ?? [];

  const purchasedItems =
    preFilteredPurchased ?? items?.filter(item => item.isPurchased) ?? [];

  // Array length is the fallback; it only counts the loaded page.
  const unpurchasedCount = totalCountUnpurchased ?? unpurchasedItems.length;
  const purchasedCount = totalCountPurchased ?? purchasedItems.length;

  const leaveRows = () => {
    onCloseAllSwipeables?.();
    // The outgoing list cannot report the end of a drag in flight, so end it
    // here or the tab bar keeps following a list the finger has left.
    onMomentumScrollEnd?.();
  };
  const handleIndexChange = (newIndex: number) => {
    leaveRows();
    setIndex(newIndex);
  };

  // Another list opens on what there is to buy, whichever tab the last one was on.
  const [lastListId, setLastListId] = useState(listId);
  if (listId !== lastListId) {
    setLastListId(listId);
    setIndex(0);
  }
  const leaveLastList = useEffectEvent(leaveRows);
  useEffect(() => {
    leaveLastList();
  }, [listId]);

  // The guide's next tip may point into the other tab, so the list goes there
  // as it comes up, at mount too when the rows are already held (adjusting
  // state during render, not an effect).
  const [lastTabForGuide, setLastTabForGuide] =
    useState<typeof tabForGuide>(null);
  if (tabForGuide !== lastTabForGuide) {
    setLastTabForGuide(tabForGuide);
    if (tabForGuide) setIndex(ROUTE_KEYS.indexOf(tabForGuide));
  }
  // The tour measures a row only while its tab shows.
  const noteTab = tour?.noteTab;
  useEffect(() => {
    noteTab?.(shoppingTabActive ? 'shopping' : 'purchased');
  }, [noteTab, shoppingTabActive]);

  const tabActions: ShoppingListTabsActions = {
    onItemPress,
    onTogglePurchase,
    onMoveToPantry,
    onQuantityPress,
    onSwipeableWillOpen,
    onSwipeableClose,
  };

  const isSearching = !!searchQuery?.trim();
  const restoreToClear = useRestoreRefusal(permissions, 'canRemoveItems');
  const clearRefusal =
    restoreToClear ??
    (isSearching ? t('shoppingListTabs.clearWhileSearching') : undefined);

  // The ids asked about are the ids removed: a line added while the question is
  // open is not among them.
  const handleClearWithConfirmation = () => {
    // A press begun before the search still fires on a now disabled button.
    if (clearRefusal) return;
    const lineIds = (shoppingTabActive ? unpurchasedItems : purchasedItems).map(
      item => item.id,
    );
    const count = lineIds.length;
    if (count === 0) return;
    alertService.alert(
      shoppingTabActive
        ? t('shoppingListTabs.clearShoppingTitle')
        : t('shoppingListTabs.clearPurchasedTitle'),
      shoppingTabActive
        ? t('shoppingListTabs.clearShoppingBody', { count })
        : t('shoppingListTabs.clearPurchasedBody', { count }),
      [
        { text: t('labels.cancel'), style: 'cancel' },
        {
          text: t('shoppingListTabs.clearAll'),
          style: 'destructive',
          onPress: () => {
            void onClearLines?.(lineIds);
          },
        },
      ],
    );
  };

  // A read still pending holds no items: its zeros are unknown, not counts.
  const counts = loading
    ? undefined
    : { shopping: unpurchasedCount, purchased: purchasedCount };

  // Counted on the whole tab, so it stays put while a search narrows the rows.
  const currentCount = shoppingTabActive ? counts?.shopping : counts?.purchased;
  const showClear =
    (permissions.canRemoveItems || !!restoreToClear) && !!currentCount;

  const isFinished =
    counts !== undefined && counts.shopping === 0 && counts.purchased > 0;
  useFinishedAnnouncement({
    listId,
    remaining: counts?.shopping,
    showsFinished:
      isFinished &&
      isScreenFocused &&
      shoppingTabActive &&
      !isTransitioning &&
      !isSearching,
  });

  const jumpTo = (key: ShoppingListTabId) => {
    const routeIndex = ROUTE_KEYS.indexOf(key);
    if (routeIndex >= 0) handleIndexChange(routeIndex);
  };

  const actionButtons: TabBarAction[] = [];

  if (showClear) {
    actionButtons.push({
      label: t('labels.clear'),
      onPress: handleClearWithConfirmation,
      disabledReason: clearRefusal,
      testID: shoppingListTestIDs.clearAllButton,
    });
  }

  // A control above the pages, not the TabView's own bar, so it stays with the
  // search, and survives a tab falling back to its empty state.
  const tabBar = (
    <View collapsable={false}>
      <FilterTabBar
        navigationState={{ index, routes }}
        jumpTo={jumpTo}
        counts={counts}
        actionButtons={actionButtons.length > 0 ? actionButtons : undefined}
      />
    </View>
  );

  // A row of its own: beside the tabs its words would take their room on a
  // narrow phone, at a large text size or in a longer language.
  const allPutAway = toPutAwayCount === 0 && !batchMoveToPantryLoading;
  const moveAllAction =
    index === 1 && purchasedItems.length > 0 && onBatchMoveToPantry ? (
      <View style={styles.moveAll}>
        <Button
          variant="outline"
          size="small"
          icon="archive-outline"
          title={t('shoppingListTabs.moveAllTitle')}
          onPress={onBatchMoveToPantry}
          disabled={allPutAway}
          loading={batchMoveToPantryLoading}
          testID={shoppingListTestIDs.batchMoveToPantryButton}
        />
        {allPutAway ? (
          <Text role="caption" tone="secondary" align="center">
            {t('moveToPantry.nothingLeftToMove')}
          </Text>
        ) : null}
      </View>
    ) : null;

  // Kept out of renderScene so TabView never re-calls it on a data change,
  // which would destroy the FlashList recycling pools.
  const shoppingTabData: ShoppingListTabData = {
    items: unpurchasedItems,
    showImages,
    onRefresh,
    refreshing,
    loading,
    disabled,
    onEndReached: onEndReachedUnpurchased,
    hasMore: hasMoreUnpurchased,
    isLoadingMore: isLoadingMoreUnpurchased,
    isTransitioning,
    // Only the visible tab drives the tab bar. `lazy` keeps both scenes mounted
    // once visited, so a hidden list's layout or restore scroll would otherwise
    // feed the same direction tracking as the one under the finger.
    onScroll: shoppingTabActive ? onScroll : undefined,
    onScrollBeginDrag: shoppingTabActive ? onScrollBeginDrag : undefined,
    onScrollEndDrag: shoppingTabActive ? onScrollEndDrag : undefined,
    onMomentumScrollEnd: shoppingTabActive ? onMomentumScrollEnd : undefined,
    scrollEventThrottle,
    listHeaderComponent: toBuyHeader,
    listFooterComponent: toBuyFooter,
    onViewPurchased: isFinished ? () => jumpTo('purchased') : undefined,
  };

  const purchasedTabData: ShoppingListTabData = {
    items: purchasedItems,
    showImages,
    onRefresh,
    refreshing,
    loading,
    disabled,
    onEndReached: onEndReachedPurchased,
    hasMore: hasMorePurchased,
    isLoadingMore: isLoadingMorePurchased,
    isTransitioning,
    onScroll: shoppingTabActive ? undefined : onScroll,
    onScrollBeginDrag: shoppingTabActive ? undefined : onScrollBeginDrag,
    onScrollEndDrag: shoppingTabActive ? undefined : onScrollEndDrag,
    onMomentumScrollEnd: shoppingTabActive ? undefined : onMomentumScrollEnd,
    scrollEventThrottle,
  };

  const tabData = {
    shopping: shoppingTabData,
    purchased: purchasedTabData,
    searchQuery: searchQuery ?? '',
  };

  // Only once loading settles with both tabs empty: a list switch empties them
  // briefly, and an active search has its own per-tab messaging.
  const showEmptyState =
    !loading &&
    !refreshing &&
    !isTransitioning &&
    !isSearching &&
    unpurchasedItems.length === 0 &&
    purchasedItems.length === 0 &&
    !!emptyState;

  return (
    <ShoppingListTabsActionsProvider actions={tabActions}>
      {/* A value, not a ref: rows call it while rendering. */}
      <ItemSwipeActionsProvider value={itemSwipeActions}>
        <ShoppingListDataProvider data={tabData}>
          <View style={styles.tabBody}>
            <ListWithControls
              controls={
                <>
                  {leadingControls}
                  {tabBar}
                  {moveAllAction}
                </>
              }
            >
              {showEmptyState ? (
                <SwipeAwareScrollComponent
                  testID={shoppingListTestIDs.emptyListScroll}
                  contentContainerStyle={styles.emptyScrollContent}
                  refreshControl={
                    onRefresh ? (
                      <ThemedRefreshControl
                        refreshing={refreshing ?? false}
                        onRefresh={onRefresh}
                      />
                    ) : undefined
                  }
                >
                  <EmptyState {...emptyState} />
                </SwipeAwareScrollComponent>
              ) : (
                <TabView
                  navigationState={{ index, routes }}
                  renderScene={renderSceneDataFree}
                  renderTabBar={noTabBar}
                  onIndexChange={handleIndexChange}
                  initialLayout={{ width: pageWidth }}
                  swipeEnabled={false}
                  // `auto` closes the keyboard as the tabs mount, which a search
                  // begun on an empty list does under the typing.
                  keyboardDismissMode="on-drag"
                  lazy={true}
                  overScrollMode="never"
                />
              )}
            </ListWithControls>
          </View>
        </ShoppingListDataProvider>
      </ItemSwipeActionsProvider>
    </ShoppingListTabsActionsProvider>
  );
};

const styles = StyleSheet.create(theme => ({
  moveAll: {
    gap: theme.spacing.xs,
  },
  tabBody: {
    flex: 1,
    // Zero elevation keeps the tab body from casting an Android shadow over the
    // floating tab bar.
    elevation: 0,
  },
  // Lets the empty state fill the viewport rather than sit at the top.
  emptyScrollContent: {
    flex: 1,
  },
}));

export { ShoppingListTabs };
