import React from 'react';
import type { StaticScreenProps } from '@react-navigation/native';
import { useKeepAwake } from '@sayem314/react-native-keep-awake';
import { useTranslation } from '#i18n';
import { PaginationFooter } from '#components/atoms/PaginationFooter';
import { SubScreen } from '#components/templates/SubScreen';
import type { BarAction } from '#components/molecules/BarActions';
import { EmptyState } from '#components/molecules/EmptyState';
import { DataStateView } from '#components/organisms/DataStateView';
import type { SwipeAction } from '#components/organisms/SwipeableItem/types';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useOpenScanner } from '#hooks/navigation/useOpenScanner';
import { useOfflineAwareError } from '#hooks/app/useOfflineAwareError';
import { useScreenTelemetry } from '#hooks/performance/useScreenTelemetry';
import { useShowShoppingListImages } from '#features/shoppingList/hooks/useShowShoppingListImages';
import { useIsApiUnavailable } from '#store/useAppStore';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { SortableShoppingList } from '#features/shoppingList/components/SortableShoppingList/SortableList';
import { StoreModeHeader } from '#features/shoppingList/components/storeMode/StoreModeHeader';
import { ShoppingListPermissionsProvider } from '#features/shoppingList/context/ShoppingListPermissionsContext';
import {
  ShoppingListModalsProvider,
  useShoppingListModalActions,
} from '#features/shoppingList/context/ShoppingListModalsContext';
import { useRestoreRefusal } from '#features/shoppingList/hooks/useAddRefusal';
import { useStoreMode } from '#features/shoppingList/hooks/useStoreMode';
import { ListWithControls } from '#components/templates/ListWithControls';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { HeldDataGate } from '#components/templates/HeldDataGate';

type StoreModeProps = StaticScreenProps<{ listId: string }>;

const noop = () => {};

/** The list and its header; inside the providers, so it can open their sheets. */
const StoreModeBody: React.FC<{
  listId: string;
  storeMode: ReturnType<typeof useStoreMode>;
}> = ({ listId, storeMode: { state, actions } }) => {
  const { t } = useTranslation('shoppingList');
  const { goBack, toShoppingListItemDetail } = useAppNavigation();
  const { openMoveToAisle, openPurchaseAmount, openQuantityEdit } =
    useShoppingListModalActions();
  const showImages = useShowShoppingListImages();
  const done = () => {
    actions.finishShop();
    goBack();
  };
  const networkWithheld = useIsApiUnavailable();
  const refresh = usePullToRefresh(actions.refetch);

  // A read, failed or in flight, leaves the lines the trip holds on screen: in
  // a store with weak signal, a refresh must not take the list away. A trip
  // whose lines are all in the cart holds lines too.
  const holdsLines = state.items.length > 0;
  const failure = useOfflineAwareError(state.error, holdsLines);
  if (state.loading && !holdsLines) {
    return <DataStateView state="loading" onRetry={actions.refetch} />;
  }
  if (!holdsLines && (failure.offline || failure.error)) {
    return (
      <DataStateView
        state={failure.offline ? 'offline' : 'error'}
        onRetry={actions.refetch}
      />
    );
  }

  const inCart = state.tab === 'cart';
  const canMoveAisle = !inCart && state.permissions.canEditItems;
  const moveToAisle = (id: string): SwipeAction => ({
    key: 'aisle',
    icon: 'storefront-outline',
    label: t('shoppingListScreens.aisles.move'),
    onPress: () => openMoveToAisle(id),
  });

  return (
    <ListWithControls
      controls={
        <StoreModeHeader
          cartCount={state.cartCount}
          totalCount={state.totalCount}
          estimate={state.estimate}
          storeName={state.storeName}
          homeId={state.homeId}
          canChooseStore={state.canChooseStore}
          onChooseStore={actions.chooseStore}
          routeNote={state.routeNote}
          aisles={state.aisles}
          lineCount={state.lineCount}
          tab={state.tab}
          onTabChange={actions.setTab}
        />
      }
    >
      <SortableShoppingList
        perfName="StoreModeList"
        items={state.rows}
        showImages={showImages}
        onItemPress={id => toShoppingListItemDetail({ listId, itemId: id })}
        itemSwipeActions={id =>
          canMoveAisle ? { left: [moveToAisle(id)] } : undefined
        }
        onTogglePurchase={(id, opts) => {
          // A long-press records what the line cost; a cart row, bought,
          // opens its detail instead.
          if (opts?.withDetails) {
            openPurchaseAmount(id);
            return;
          }
          void actions.toggleLine(id);
        }}
        // A cart row's badge, bought, disables itself.
        onQuantityPress={openQuantityEdit}
        onEndReached={inCart ? actions.loadMoreCart : undefined}
        ListFooterComponent={
          <PaginationFooter
            hasMore={state.hasMore}
            isFetchingMore={state.isLoadingMore}
            itemCount={state.rows.length}
            networkWithheld={networkWithheld}
          />
        }
        refreshing={refresh.refreshing}
        onRefresh={refresh.onRefresh}
        ListEmptyComponent={
          inCart ? (
            <EmptyState
              icon="cart-outline"
              title={t('shoppingListScreens.storeMode.cartEmpty')}
            />
          ) : (
            <EmptyState
              icon="checkmark-done-outline"
              title={t('shoppingListScreens.storeMode.allDone')}
              description={t('shoppingListScreens.storeMode.allDoneHint', {
                done: t('labels.done'),
              })}
              action={{ label: t('labels.done'), onPress: done }}
            />
          )
        }
      />
    </ListWithControls>
  );
};

/** The screen's frame; inside the providers, so a scan can open the add sheet. */
const StoreModeFrame: React.FC<{
  listId: string;
  storeMode: ReturnType<typeof useStoreMode>;
}> = ({ listId, storeMode }) => {
  const { t } = useTranslation('shoppingList');
  const { goBack } = useAppNavigation();
  const { openAddItemManually } = useShoppingListModalActions();
  const openScanner = useOpenScanner(openAddItemManually);
  const { state, actions } = storeMode;
  const restoreToTick = useRestoreRefusal(
    state.permissions,
    'canMarkPurchased',
  );
  const canScan = state.permissions.canMarkPurchased || !!restoreToTick;
  const scanAction: BarAction[] = canScan
    ? [
        {
          icon: 'barcode-outline',
          accessibilityLabel: t('labels.scanBarcode'),
          onPress: () =>
            openScanner({ source: 'storeMode', shoppingListId: listId }),
          disabledReason: restoreToTick,
          testID: shoppingListTestIDs.storeModeScan,
        },
      ]
    : [];

  return (
    <SubScreen
      testID={shoppingListTestIDs.storeModeScreen}
      title={state.listName ?? t('labels.shoppingList')}
      actions={[
        ...scanAction,
        {
          label: t('labels.done'),
          variant: 'primary',
          onPress: () => {
            actions.finishShop();
            goBack();
          },
          testID: shoppingListTestIDs.storeModeDone,
        },
      ]}
      scroll="list"
      gutter="none"
    >
      <StoreModeBody listId={listId} storeMode={storeMode} />
    </SubScreen>
  );
};

/**
 * Store mode: one list walked aisle by aisle in the store's order, the screen
 * kept awake. Opt-in from Settings while it is measured against the list.
 */
const StoreModeContent: React.FC<StoreModeProps> = ({ route }) => {
  const { listId } = route.params;
  useKeepAwake();

  const storeMode = useStoreMode(listId);
  const { state, actions } = storeMode;

  useScreenTelemetry(
    'StoreMode',
    () => ({
      list_id: listId,
      line_count: state.lineCount,
      aisle_count: state.aisles.length,
      cart_count: state.cartCount,
    }),
    !state.loading,
  );

  return (
    <ShoppingListPermissionsProvider permissions={state.permissions}>
      <ShoppingListModalsProvider
        currentListId={listId}
        items={state.items}
        recordPurchase={actions.recordPurchase}
        searchQuery=""
        onSearchQueryClear={noop}
      >
        <StoreModeFrame listId={listId} storeMode={storeMode} />
      </ShoppingListModalsProvider>
    </ShoppingListPermissionsProvider>
  );
};

export const StoreMode: typeof StoreModeContent = props => {
  const { t } = useTranslation('shoppingList');
  const { goBack } = useAppNavigation();
  return (
    <HeldDataGate
      header={{ title: t('labels.shoppingList'), back: goBack }}
      testID={shoppingListTestIDs.storeModeScreen}
    >
      <StoreModeContent {...props} />
    </HeldDataGate>
  );
};
