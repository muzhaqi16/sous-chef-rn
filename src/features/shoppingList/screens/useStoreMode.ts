import { useState } from 'react';
import { useTranslation } from '#i18n';
import type { FormatCurrency } from '#domain/money';
import { useFormatCurrency } from '#hooks/settings/useMoney';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { useUser } from '#store/useAppStore';
import {
  isAisleHeader,
  type ShoppingListEntry,
  type ShoppingListRowItem,
} from '#features/shoppingList/components/SortableShoppingList/types';
import { aisleAfter, type AisleTab } from '#entities/shoppingList/domain/aisle';
import { linesInAisle } from '#features/shoppingList/components/SortableShoppingList/aisleRows';
import {
  formatCostToGo,
  useListCostToGo,
  type ListCostToGo,
} from '../hooks/useListCostToGo';
import { useShoppingListManagement } from '../hooks/useShoppingListManagement';
import { useShoppingListTransformMulti } from './useShoppingListTransform';
import { useShoppingListPermissions } from '../hooks/useShoppingListPermissions';
import { useShoppingListActions } from '../hooks/useShoppingListActions';
import { useShoppedStore } from '../hooks/useShoppedStore';
import { useEditList } from '../offline/listWrites';
import { startTrip } from '../store/tripStore';
import { useAisleView } from './useAisleView';

/** An aisle, every aisle, or what is already in the cart. */
export type StoreModeTab = AisleTab | 'cart';

/** What the lines left would cost, by typed estimate else recorded prices. */
export interface StoreModeEstimate {
  price: string;
  /** How many of the lines left carry a price. */
  priced: number;
  lines: number;
  /** Whose prices they are, while the trip is at another store. */
  pricedAt: string | null;
}

/** Store mode's line of what is left to buy, from the list's cost to go. */
function estimateOf(
  cost: ListCostToGo | null,
  format: FormatCurrency,
  pricedAt: string | null,
): StoreModeEstimate | null {
  const price = cost && formatCostToGo(cost, format);
  return cost && price
    ? { price, priced: cost.pricedLines, lines: cost.lines, pricedAt }
    : null;
}

function rowsFor(
  tab: StoreModeTab,
  aisleEntries: ShoppingListEntry[],
  cart: ShoppingListRowItem[],
): ShoppingListEntry[] {
  if (tab === 'cart') return cart;
  if (tab === 'all') return aisleEntries;
  return linesInAisle(aisleEntries, tab);
}

/**
 * Store mode: one list walked aisle by aisle, every line loaded so an aisle
 * cannot miss one on a later page. When the open aisle's last line is ticked,
 * the next aisle on the walk opens.
 */
export function useStoreMode(listId: string) {
  const user = useUser();
  const {
    shoppingList,
    rawUnpurchasedItems,
    rawPurchasedItems,
    loading,
    error,
    totalCountUnpurchased,
    totalCountPurchased,
    hasMoreUnpurchased,
    isLoadingMoreUnpurchased,
    hasMorePurchased,
    isLoadingMorePurchased,
    loadMorePurchased,
    removeItem,
    toggleItem,
    recordPurchase,
    refetch,
  } = useShoppingListManagement(listId);

  const costToGo = useListCostToGo(listId);
  const { store: shopped, homeId } = useShoppedStore(listId);
  const listStore = shoppingList?.targetStore ?? null;
  const { unpurchasedItems: lines, purchasedItems: cart } =
    useShoppingListTransformMulti({ rawUnpurchasedItems, rawPurchasedItems });
  const { aisleEntries, routeNote } = useAisleView(
    listId,
    shopped?.id ?? null,
    lines,
  );
  const aisles = aisleEntries.filter(isAisleHeader);

  const [tab, setTab] = useState<StoreModeTab>('all');
  const walk = aisles.map(aisle => aisle.department);
  const walkKey = walk.join();
  const [seen, setSeen] = useState({ key: walkKey, walk });
  if (seen.key !== walkKey) {
    setSeen({ key: walkKey, walk });
    if (tab !== 'all' && tab !== 'cart' && !walk.includes(tab)) {
      setTab(aisleAfter(seen.walk, tab, walk));
    }
  }

  const permissions = useShoppingListPermissions(shoppingList, user?.id);
  const { handleTogglePurchase } = useShoppingListActions({
    currentListId: listId,
    toggleItem,
    removeItem,
  });

  const { t } = useTranslation('shoppingList');
  const money = useFormatCurrency();
  const { pickStore } = useEditList();
  /** Moves the trip there; a list kept for no store yet is kept for it too. */
  const chooseStore = async (store: { id: string; name: string }) => {
    startTrip(listId, store);
    if (listStore || !permissions.canEditList) return;
    if (!(await pickStore(listId, store))) {
      toastService.error(t('errors.saveSettingsFailed'));
    }
  };

  const isToBuy = (lineId: string) =>
    rawUnpurchasedItems.some(({ id }) => id === lineId);
  const tickLine = (lineId: string) => {
    if (isToBuy(lineId)) {
      Telemetry.trackEvent('store_mode_item_ticked', { via: 'tap' });
    }
    return handleTogglePurchase(lineId);
  };
  const tickWithPrice: typeof recordPurchase = async (lineId, ...paid) => {
    const isTick = isToBuy(lineId);
    const recorded = await recordPurchase(lineId, ...paid);
    if (recorded && isTick) {
      Telemetry.trackEvent('store_mode_item_ticked', { via: 'price_sheet' });
    }
    return recorded;
  };
  /** Counts the shop that Done ends; with nothing in the cart, there was none. */
  const finishShop = () => {
    if (totalCountPurchased === 0) return;
    Telemetry.trackEvent('shop_finished', {
      from: 'store_mode',
      bought: totalCountPurchased,
      left: totalCountUnpurchased,
    });
  };

  return {
    state: {
      listName: shoppingList?.name ?? null,
      storeName: shopped?.name ?? null,
      homeId,
      canChooseStore: permissions.canMarkPurchased,
      tab,
      rows: rowsFor(tab, aisleEntries, cart),
      hasMore: tab === 'cart' ? hasMorePurchased : hasMoreUnpurchased,
      isLoadingMore:
        tab === 'cart' ? isLoadingMorePurchased : isLoadingMoreUnpurchased,
      aisles,
      lineCount: lines.length,
      cartCount: totalCountPurchased,
      totalCount: totalCountUnpurchased + totalCountPurchased,
      // The lines are priced for the list's store, wherever the trip is.
      estimate: estimateOf(
        costToGo,
        money,
        listStore && listStore.id !== shopped?.id ? listStore.name : null,
      ),
      routeNote,
      permissions,
      /** Every loaded line, for the sheets the rows open. */
      items: [...rawUnpurchasedItems, ...rawPurchasedItems],
      // False once any line to buy is held; a cart's lines do not count.
      loading,
      error,
    },
    actions: {
      setTab,
      chooseStore,
      toggleLine: tickLine,
      loadMoreCart: loadMorePurchased,
      recordPurchase: tickWithPrice,
      finishShop,
      refetch,
    },
  };
}
