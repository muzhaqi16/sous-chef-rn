import React, { useEffect } from 'react';
import { useTranslation } from '#i18n';
import { useIsFocused, useRoute } from '@react-navigation/native';
import { SearchBar } from '#components/molecules/SearchBar';
import { ListWithControls } from '#components/templates/ListWithControls';
import { FilterTabBar } from '#features/shoppingList/components/ShoppingListTabs/FilterTabBar';
import { ShoppingListErrorBoundary } from '#components/providers/ScreenErrorBoundary';
import { DeferredScreen } from '#components/performance/DeferredScreen';
import { ShoppingListSkeleton } from '#features/shoppingList/components/skeletons/ShoppingListSkeleton';

import { useSetSelectedShoppingListId } from '#store/useAppStore';
import { useShoppingListScreen } from '#features/shoppingList/screens/useShoppingListScreen';
import { ShoppingListModalsProvider } from '#features/shoppingList/context/ShoppingListModalsContext';
import { FirstShopTourProvider } from '#features/shoppingList/context/FirstShopTourContext';
import { useTabBarState } from '#context/TabBarActionsContext';
import { useTabScreenLifecycle } from '#hooks/performance/useTabScreenLifecycle';

import { ShoppingListMainContent } from '#features/shoppingList/components/ShoppingListMainContent';
import { Screen } from '#components/templates/Screen';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';

/**
 * Inner component that runs all heavy hooks.
 * Only mounts after DeferredScreen gates rendering, so the skeleton paints instantly.
 */
const ShoppingListMainInner: React.FC = () => {
  // Deep link `shopping/:listId` selects that list; the selection store drives
  // which list `useShoppingListScreen` resolves. RN's global param-list
  // registration types tab-route params as `object`, so read the segment off
  // the route directly.
  const route = useRoute();
  const deepLinkedListId = (route.params as { listId?: string } | undefined)
    ?.listId;
  const setSelectedShoppingListId = useSetSelectedShoppingListId();
  useEffect(() => {
    if (deepLinkedListId) {
      setSelectedShoppingListId(deepLinkedListId);
    }
  }, [deepLinkedListId, setSelectedShoppingListId]);

  // --- Screen Data Hook ---
  const screenData = useShoppingListScreen();
  const { addButtonRect, isOverlayOpen } = useTabBarState();
  const isFocused = useIsFocused();

  // --- Lifecycle: optimistic restoration, cache persistence, perf tracking ---
  useTabScreenLifecycle({
    screenName: 'ShoppingListMain',
    telemetryProperties: () => ({
      list_id: screenData.state.currentListId,
      item_count:
        screenData.state.totalCountUnpurchased +
        screenData.state.totalCountPurchased,
      purchased_count: screenData.state.totalCountPurchased,
      has_lists: screenData.state.lists.length > 0,
    }),
  });

  return (
    <FirstShopTourProvider
      hasList={screenData.state.lists.length > 0}
      unpurchasedCount={screenData.state.rawUnpurchasedItems.length}
      hasPurchasedToMove={screenData.state.rawPurchasedItems.some(
        item => !item.purchaseInfo.movedToPantryAt,
      )}
      addButtonRect={addButtonRect}
      isPaused={!isFocused || isOverlayOpen}
    >
      <ShoppingListModalsProvider
        currentListId={screenData.state.currentListId}
        items={[
          ...screenData.state.rawUnpurchasedItems,
          ...screenData.state.rawPurchasedItems,
        ]}
        recordPurchase={screenData.actions.recordPurchase}
        searchQuery={screenData.state.searchQuery}
        onSearchQueryClear={() => screenData.actions.setSearchQuery('')}
      >
        <ShoppingListMainContent screenData={screenData} />
      </ShoppingListModalsProvider>
    </FirstShopTourProvider>
  );
};

const noop = () => {};

const ShoppingListMainFallback: React.FC = () => {
  const { t } = useTranslation();
  const skeletonRoutes = [
    { key: 'shopping', title: t('shoppingListScreen.tabShopping') },
    { key: 'purchased', title: t('shoppingListScreen.tabPurchased') },
  ];
  return (
    <Screen
      testID={shoppingListTestIDs.screen}
      header={{
        variant: 'tab',
        title: t('labels.shoppingList'),
      }}
      scroll="list"
      gutter="none"
    >
      <ListWithControls
        controls={
          <>
            <SearchBar
              value=""
              onChangeText={noop}
              placeholder={t('shoppingListScreen.searchPlaceholder')}
              editable={false}
            />
            <FilterTabBar
              navigationState={{ index: 0, routes: skeletonRoutes }}
              jumpTo={noop}
              counts={{ shopping: 0, purchased: 0 }}
            />
          </>
        }
      >
        <ShoppingListSkeleton />
      </ListWithControls>
    </Screen>
  );
};

// Screen-level error boundary prevents full app reset on mutation failures
export const ShoppingListMain: React.FC = () => {
  const { t } = useTranslation();
  return (
    <ShoppingListErrorBoundary>
      <HeldDataGate
        header={{ variant: 'tab', title: t('labels.shoppingList') }}
        testID={shoppingListTestIDs.screen}
      >
        <DeferredScreen
          fallback={<ShoppingListMainFallback />}
          component={ShoppingListMainInner}
        />
      </HeldDataGate>
    </ShoppingListErrorBoundary>
  );
};
