import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import type { ListStore } from '#entities/shoppingList/domain/shoppingList';
import { useAllHeldStores, useLastUsedStore } from '#entities/store/storeData';
import { purchaseStoreOf } from '#features/shoppingList/domain/purchaseStore';
import { useTripOn } from '#features/shoppingList/store/tripStore';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useShoppingListDetails } from './useShoppingListDetails';

/** The store a list is being shopped at, and the household a pick is for. */
interface ShoppedList {
  /** Where an item ticked now is bought, with its chain where held. */
  readonly store: ListStore | null;
  /** The list's household, whose usual stores a pick lists first. */
  readonly homeId: string | null;
}

/** `store` with its chain, where one of the `held` stores states it. */
const withChain = (
  store: PurchaseStore,
  held: readonly Pick<ListStore, 'id' | 'chain'>[],
): ListStore => ({
  ...store,
  chain: held.find(({ id }) => id === store.id)?.chain ?? null,
});

/** The store a list is being shopped at, live. */
export function useShoppedStore(
  listId: string | null | undefined,
): ShoppedList {
  const { shoppingList } = useShoppingListDetails(listId ?? undefined);
  const trip = useTripOn(listId ?? null);
  const heldStores = useAllHeldStores();
  const homeId = shoppingList?.homeId ?? null;
  const lastUsed = useLastUsedStore(homeId);
  const pricesOn = useBudgetAndPricesEnabled();

  const list = shoppingList?.targetStore ?? null;
  const { store } = purchaseStoreOf<ListStore>({
    trip: trip && withChain(trip, list ? [list, ...heldStores] : heldStores),
    list,
    lastUsed: shoppingList && lastUsed,
    pricesOn,
  });
  return { store, homeId };
}
