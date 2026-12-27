import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import { SHOPPING_LIST_TABLE } from '#entities/shoppingList/listRows.generated';
import { heldLastUsedStore } from '#entities/store/storeData';
import {
  purchaseStoreOf,
  type ShoppedStore,
} from '#features/shoppingList/domain/purchaseStore';
import { tripStoreNow } from '#features/shoppingList/store/tripStore';
import { heldRow } from '#replica/useRow';

interface Shopper {
  userId: string | null;
  pricesOn: boolean;
}

/**
 * Where an item ticked now on a list is bought, `picked` being the store
 * chosen for it alone. `useShoppedStore` shows the same answer.
 */
export function shoppedStoreNow(
  listId: string,
  { userId, pricesOn }: Shopper,
  picked?: PurchaseStore | null,
): ShoppedStore {
  const list = heldRow(SHOPPING_LIST_TABLE, listId);
  return purchaseStoreOf<PurchaseStore>({
    picked,
    trip: tripStoreNow(listId),
    list: list?.targetStore ?? null,
    lastUsed:
      list && pricesOn ? heldLastUsedStore(list.homeId ?? null, userId) : null,
    pricesOn,
  });
}
