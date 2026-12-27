import React, { useEffect, useState } from 'react';
import { useTranslation } from '#i18n';
import { useIsFocused, useRoute } from '@react-navigation/native';
import { SearchBar } from '#components/molecules/SearchBar';
import { ListWithControls } from '#components/templates/ListWithControls';
import { FilterTabBar } from '#features/shoppingList/components/ShoppingListTabs/FilterTabBar';
import { ShoppingListErrorBoundary } from '#components/providers/ScreenErrorBoundary';
import { DeferredScreen } from '#components/performance/DeferredScreen';
import { ShoppingListSkeleton } from '#features/shoppingList/components/skeletons/ShoppingListSkeleton';

import {
  useSelectedShoppingListId,
  useSetSelectedShoppingListId,
} from '#store/useAppStore';
import { useShoppingListsQuery } from '#features/shoppingList/hooks/useShoppingListsQuery';
import { activeShoppingListId } from '#features/shoppingList/hooks/useActiveShoppingListId';
import type { BarAction } from '#components/molecules/BarActions';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useStoreModeEnabled } from '#features/shoppingList/hooks/useStoreModeEnabled';
import { useShoppingListScreen } from '#features/shoppingList/screens/useShoppingListScreen';
import { useListShareOffer } from '#features/shoppingList/hooks/useListShareOffer';
import { ShoppingListModalsProvider } from '#features/shoppingList/context/ShoppingListModalsContext';
import {
  ListAddOfferContext,
  type ListAddOfferSource,
} from '#features/shoppingList/context/ListAddOfferContext';
import {
  ListLeftOffContext,
  type ListLeftOffSource,
} from '#features/shoppingList/context/ListLeftOffContext';
import {
  ListStockCheckContext,
  type ListStockCheckSource,
} from '#features/shoppingList/context/ListStockCheckContext';
import { FirstShopTourProvider } from '#features/shoppingList/context/FirstShopTourContext';
import { useTabBarState } from '#context/TabBarActionsContext';
import { useOverlayOpen } from '#components/providers/OverlayBackdropProvider';
import { useTabScreenLifecycle } from '#hooks/performance/useTabScreenLifecycle';

import { ShoppingListMainContent } from '#features/shoppingList/components/ShoppingListMainContent';
import { Screen } from '#components/templates/Screen';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { awaitsPantry } from '#entities/shoppingList/domain/listLine';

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
  const isFocused = useIsFocused();
  const overlayOpen = useOverlayOpen();
  const drawStockCheck = ListStockCheckContext.useValue();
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

  // Items are added from a sheet over the list: an offer on it waits for that.
  const inView = isFocused && !overlayOpen;
  return drawStockCheck({
    listId: screenData.state.currentListId ?? null,
    toBuyIds: screenData.state.rawUnpurchasedItems.map(({ id }) => id),
    inView,
    children: stockCheck => (
      <ShoppingListMainBody
        screenData={screenData}
        stockCheck={stockCheck}
        isFocused={isFocused}
        inView={inView}
      />
    ),
  });
};

/** The list under its offers: the stock check first, as it is of no use once the person has left. */
const ShoppingListMainBody: React.FC<{
  screenData: ReturnType<typeof useShoppingListScreen>;
  stockCheck: React.ReactElement | null;
  isFocused: boolean;
  inView: boolean;
}> = ({ screenData, stockCheck, isFocused, inView }) => {
  const { addButtonRect, isOverlayOpen } = useTabBarState();
  const shareOffer = useListShareOffer({
    listId: screenData.state.currentListId,
    toBuy: screenData.state.totalCountUnpurchased,
    inView: inView && !stockCheck,
  });
  // As the offer last came to rest: until it does again, the rows slide with it.
  const [offerRests, setOfferRests] = useState(shareOffer.open);

  return (
    <FirstShopTourProvider
      hasList={screenData.state.lists.length > 0}
      unpurchasedCount={screenData.state.rawUnpurchasedItems.length}
      hasPurchasedToMove={screenData.state.rawPurchasedItems.some(awaitsPantry)}
      addButtonRect={addButtonRect}
      isPaused={!isFocused || isOverlayOpen}
      rowsMoving={offerRests !== shareOffer.open}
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
        <ShoppingListMainContent
          screenData={screenData}
          stockCheck={stockCheck}
          shareOffer={shareOffer}
          onShareOfferRest={setOfferRests}
        />
      </ShoppingListModalsProvider>
    </FirstShopTourProvider>
  );
};

const noop = () => {};

const ShoppingListMainFallback: React.FC = () => {
  const { t } = useTranslation('shoppingList');
  // The loaded header (`ShoppingListMainContent`), over the list
  // `useShoppingListSelection` picks: the persisted pick, else the default.
  const selectedId = useSelectedShoppingListId();
  const { lists } = useShoppingListsQuery();
  const listId = selectedId ?? activeShoppingListId(lists, null);
  const list = lists.find(summary => summary.id === listId);
  const budgetAndPricesEnabled = useBudgetAndPricesEnabled();
  const storeModeEnabled = useStoreModeEnabled();
  const headerActions: BarAction[] = [];
  if (budgetAndPricesEnabled && listId) {
    headerActions.push({
      icon: 'wallet-outline',
      onPress: noop,
      accessibilityLabel: t('labels.budgetAndPrices'),
    });
  }
  if (storeModeEnabled && listId) {
    headerActions.push({
      icon: 'storefront-outline',
      onPress: noop,
      accessibilityLabel: t('shoppingListScreens.storeMode.open'),
    });
  }
  const skeletonRoutes = [
    { key: 'shopping', title: t('shoppingListScreen.tabShopping') },
    { key: 'purchased', title: t('shoppingListScreen.tabPurchased') },
  ];
  return (
    <Screen
      header={
        lists.length > 0
          ? {
              variant: 'tab',
              title: list?.name ?? t('labels.shoppingList'),
              switchable: { onPress: noop },
              actions: headerActions.length > 0 ? headerActions : undefined,
            }
          : { variant: 'tab', title: t('labels.shoppingList') }
      }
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
export const ShoppingListMain: React.FC<{
  AddOffer: ListAddOfferSource;
  LeftOff: ListLeftOffSource;
  StockCheck: ListStockCheckSource;
}> = ({ AddOffer, LeftOff, StockCheck }) => {
  const { t } = useTranslation('shoppingList');
  return (
    <ShoppingListErrorBoundary>
      <HeldDataGate
        header={{ variant: 'tab', title: t('labels.shoppingList') }}
        testID={shoppingListTestIDs.screen}
      >
        <AddOffer>
          {offer => (
            <ListAddOfferContext.Provider value={offer}>
              <ListLeftOffContext.Provider
                value={props => <LeftOff {...props} />}
              >
                <ListStockCheckContext.Provider
                  value={props => <StockCheck {...props} />}
                >
                  <DeferredScreen
                    fallback={<ShoppingListMainFallback />}
                    component={ShoppingListMainInner}
                  />
                </ListStockCheckContext.Provider>
              </ListLeftOffContext.Provider>
            </ListAddOfferContext.Provider>
          )}
        </AddOffer>
      </HeldDataGate>
    </ShoppingListErrorBoundary>
  );
};
