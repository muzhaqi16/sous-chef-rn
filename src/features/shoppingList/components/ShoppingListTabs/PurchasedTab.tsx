import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import Animated, { FadeOut } from 'react-native-reanimated';

import { SkeletonList } from '#features/shoppingList/components/SkeletonList';
import { ShoppingListItemSkeleton } from '#features/shoppingList/components/skeletons/ShoppingListItemSkeleton';
import { EmptyState } from '#components/molecules/EmptyState';
import { useDeferredRender } from '#hooks/performance/useDeferredRender';
import { StaggeredTabContent } from './StaggeredTabContent';
import { useShoppingListTabsActions } from './ShoppingListTabsActionsContext';
import {
  useShoppingListData,
  useShoppingListSearchQuery,
} from './ShoppingListDataContext';
import { motion } from '#theme/motion';

const PurchasedTabComponent: React.FC = () => {
  // PERF: All data from context so renderScene in ShoppingListTabs is data-free and stable
  const actions = useShoppingListTabsActions();
  const {
    items,
    showImages,
    onRefresh,
    refreshing,
    loading,
    disabled,
    onEndReached,
    hasMore,
    isLoadingMore,
    isTransitioning,
    onScroll,
    onScrollBeginDrag,
    onScrollEndDrag,
    onMomentumScrollEnd,
    scrollEventThrottle,
    listHeaderComponent,
  } = useShoppingListData('purchased');
  // PERFORMANCE: Defer heavy SortableShoppingList render until after navigation completes
  // This ensures smooth screen transitions by showing skeletons during navigation animation
  const isReady = useDeferredRender();

  // First FlashList layout commit with rows visible — see ShoppingTab for the
  // full rationale. A settled EMPTY list never fires it, so every condition
  // below pairs it with a length check.
  const [listPainted, setListPainted] = useState(false);
  const handleFirstContentLayout = () => setListPainted(true);

  // As on the Shopping tab: up until its rows show and while the list is not
  // read; the exit fade is the anti-flash smoothing.
  const showSkeletons =
    !isReady ||
    isTransitioning ||
    !!loading ||
    (items.length > 0 && !listPainted);

  const { t } = useTranslation('shoppingList');
  const searchQuery = useShoppingListSearchQuery();

  const displayQuery =
    searchQuery.length > 30 ? searchQuery.slice(0, 30) + '...' : searchQuery;

  const emptyComponent = searchQuery.trim() ? (
    <EmptyState
      icon="search-outline"
      title={t('empty.noResultsFor', {
        query: displayQuery,
      })}
      description={t('shoppingListScreens.purchasedSearchNoMatch')}
    />
  ) : (
    <EmptyState
      icon="cart-outline"
      title={t('shoppingListScreens.purchasedEmptyTitle')}
      description={t('shoppingListScreens.purchasedEmptyDescription')}
    />
  );

  return (
    <View style={tabStyles.container}>
      {/* Content layer — always mounted so FlashList recycling pool is preserved */}
      <View
        style={tabStyles.contentFill}
        pointerEvents={showSkeletons ? 'none' : 'auto'}
      >
        <StaggeredTabContent
          items={items}
          showImages={showImages}
          onItemPress={actions.onItemPress}
          onTogglePurchase={actions.onTogglePurchase}
          onMoveToPantry={actions.onMoveToPantry}
          onQuantityPress={actions.onQuantityPress}
          onRefresh={onRefresh}
          refreshing={refreshing}
          disabled={disabled}
          onSwipeableWillOpen={actions.onSwipeableWillOpen}
          onSwipeableClose={actions.onSwipeableClose}
          onEndReached={onEndReached}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          listEmptyComponent={showSkeletons ? null : emptyComponent}
          onScroll={onScroll}
          onScrollBeginDrag={onScrollBeginDrag}
          onScrollEndDrag={onScrollEndDrag}
          onMomentumScrollEnd={onMomentumScrollEnd}
          scrollEventThrottle={scrollEventThrottle}
          listHeaderComponent={listHeaderComponent}
          onFirstContentLayout={handleFirstContentLayout}
        />
      </View>

      {/* Skeleton overlay — Reanimated exiting prop handles fade-out + unmount */}
      {showSkeletons ? (
        <Animated.View
          exiting={FadeOut.duration(motion.timing.STANDARD)}
          style={tabStyles.absoluteFill}
          pointerEvents="none"
        >
          <SkeletonList
            SkeletonComponent={ShoppingListItemSkeleton}
            count={10}
          />
        </Animated.View>
      ) : null}
    </View>
  );
};

const tabStyles = StyleSheet.create(theme => ({
  container: { flex: 1 },
  contentFill: { flex: 1 },
  absoluteFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.colors.background,
  },
}));

export const PurchasedTab = PurchasedTabComponent;
