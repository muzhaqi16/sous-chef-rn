import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import { useShoppingListPermissions } from '#features/shoppingList/hooks/useShoppingListPermissions';
import { useStoreModeEnabled } from '#features/shoppingList/hooks/useStoreModeEnabled';
import {
  startTrip,
  useTripsLoaded,
} from '#features/shoppingList/store/tripStore';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { Telemetry } from '#services/telemetry';
import { useUser } from '#store/useAppStore';

/**
 * Opens store mode with the person's trip at `store`, leaving the list's own
 * store as it is; null where they can't shop there: a whole chain names no
 * store, store mode is off, or they may not tick the list's items.
 */
export function useShopHere(
  listId: string,
  store: PurchaseStore | null,
): (() => void) | null {
  const { shoppingList } = useShoppingListDetails(listId);
  const { canMarkPurchased } = useShoppingListPermissions(
    shoppingList,
    useUser()?.id,
  );
  const storeModeOn = useStoreModeEnabled();
  const { toStoreMode } = useAppNavigation();
  useTripsLoaded();

  if (!store || !storeModeOn || !canMarkPurchased) return null;
  return () => {
    Telemetry.trackEvent('shop_here');
    startTrip(listId, store);
    toStoreMode({ listId });
  };
}
