import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import Animated, { FadeOut } from 'react-native-reanimated';

import { SkeletonList } from '#features/shoppingList/components/SkeletonList';
import { ShoppingListItemSkeleton } from '#features/shoppingList/components/skeletons/ShoppingListItemSkeleton';
import {
  EmptyState,
  type EmptyStateProps,
} from '#components/molecules/EmptyState';
import { ShoppingEmptyIllustration } from '#features/shoppingList/components/ShoppingEmptyIllustration';
import { useDeferredRender } from '#hooks/performance/useDeferredRender';
import { useNoMatchCopy } from '#hooks/search/useNoMatchCopy';
import { StaggeredTabContent } from './StaggeredTabContent';
import { useShoppingListTabsActions } from './ShoppingListTabsActionsContext';
import {
  useShoppingListData,
  useShoppingListSearchQuery,
} from './ShoppingListDataContext';
import { useShoppingListModalActions } from '#features/shoppingList/context/ShoppingListModalsContext';
import { useAddRefusal } from '#features/shoppingList/hooks/useAddRefusal';
import { useShoppingListItemPermissions } from '#features/shoppingList/context/ShoppingListPermissionsContext';
import { useTabBarSetters } from '#context/TabBarActionsContext';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { motion } from '#theme/motion';
import { sampleFrames } from '#utils/measureMarks';

const ShoppingTabComponent: React.FC = () => {
  // All data via context, so ShoppingListTabs' renderScene stays data-free.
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
    listFooterComponent,
    onViewPurchased,
  } = useShoppingListData('shopping');
  // Defers the heavy list render past the navigation animation.
  const isReady = useDeferredRender();

  // First FlashList layout commit with rows VISIBLE — data being ready is not
  // that, since FlashList holds every cell at `opacity: 0` through its first
  // layout. A settled EMPTY list never fires it (`hasRealContent` is
  // `items.length > 0`), so every condition below pairs it with a length check.
  const [listPainted, setListPainted] = useState(false);
  const handleFirstContentLayout = () => setListPainted(true);

  // Up from this mount's first commit until its rows show, and while the list
  // is not read, so a loading list never reads as empty. The exit fade is the
  // anti-flash smoothing.
  const showSkeletons =
    !isReady ||
    isTransitioning ||
    !!loading ||
    (items.length > 0 && !listPainted);

  const { t } = useTranslation('shoppingList');
  const searchQuery = useShoppingListSearchQuery();
  const { openAddItemSheet } = useShoppingListModalActions();
  const { openAddMenu } = useTabBarSetters();
  const addDisabledReason = useAddRefusal(useShoppingListItemPermissions());

  const displayQuery =
    searchQuery.length > 30 ? searchQuery.slice(0, 30) + '...' : searchQuery;
  const noMatch = useNoMatchCopy(displayQuery, !hasMore);

  const addItem: EmptyStateProps['secondaryAction'] = {
    label: t('labels.addItem'),
    icon: 'add',
    onPress: () => openAddMenu('ShoppingList'),
    disabledReason: addDisabledReason,
  };

  const emptyComponent = searchQuery.trim() ? (
    <EmptyState
      icon="search-outline"
      title={noMatch.title}
      description={
        noMatch.description ??
        (addDisabledReason
          ? undefined
          : t('shoppingListScreens.searchAddPrompt'))
      }
      action={{
        label: t('labels.addItem'),
        onPress: openAddItemSheet,
        disabledReason: addDisabledReason,
      }}
    />
  ) : onViewPurchased ? (
    <EmptyState
      icon="checkmark-done-outline"
      title={t('shoppingListScreens.finishedTitle')}
      description={t('shoppingListScreens.finishedDescription')}
      action={{
        label: t('shoppingListScreens.viewPurchased'),
        onPress: onViewPurchased,
        testID: shoppingListTestIDs.viewPurchasedButton,
      }}
      secondaryAction={addItem}
    />
  ) : (
    <EmptyState
      icon={<ShoppingEmptyIllustration size="medium" />}
      title={t('shoppingListScreens.emptyTitle')}
      description={
        addDisabledReason
          ? undefined
          : t('shoppingListScreens.emptyDescription')
      }
      action={addItem}
    />
  );

  return (
    <View style={tabStyles.container}>
      {/* Always mounted, so the FlashList recycling pool survives. */}
      <View
        style={tabStyles.contentFill}
        pointerEvents={showSkeletons ? 'none' : 'auto'}
      >
        <StaggeredTabContent
          items={items}
          showImages={showImages}
          onItemPress={actions.onItemPress}
          onTogglePurchase={actions.onTogglePurchase}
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
          onScrollBeginDrag={() => {
            sampleFrames('scrollFrames', 2000);
            onScrollBeginDrag?.();
          }}
          onScrollEndDrag={onScrollEndDrag}
          onMomentumScrollEnd={onMomentumScrollEnd}
          scrollEventThrottle={scrollEventThrottle}
          listHeaderComponent={listHeaderComponent}
          listFooterComponent={listFooterComponent}
          onFirstContentLayout={handleFirstContentLayout}
        />
      </View>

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

export const ShoppingTab = ShoppingTabComponent;
