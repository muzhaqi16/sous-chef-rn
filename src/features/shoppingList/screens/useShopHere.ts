import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import { useRestoreRefusal } from '#features/shoppingList/hooks/useAddRefusal';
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
 * store, store mode is off, or they may not tick the list's items. A list to
 * restore first says so.
 */
export function useShopHere(
  listId: string,
  store: PurchaseStore | null,
): { onPress: () => void; disabledReason?: string } | null {
  const { shoppingList } = useShoppingListDetails(listId);
  const permissions = useShoppingListPermissions(shoppingList, useUser()?.id);
  const disabledReason = useRestoreRefusal(permissions, 'canMarkPurchased');
  const storeModeOn = useStoreModeEnabled();
  const { toStoreMode } = useAppNavigation();
  useTripsLoaded();

  if (!store || !storeModeOn) return null;
  if (!permissions.canMarkPurchased && !disabledReason) return null;
  return {
    onPress: () => {
      Telemetry.trackEvent('shop_here');
      startTrip(listId, store);
      toStoreMode({ listId });
    },
    disabledReason,
  };
}
