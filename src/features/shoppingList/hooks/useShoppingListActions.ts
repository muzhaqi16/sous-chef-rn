import { useRef } from 'react';
import type { ShoppingListLine } from '#entities/shoppingList/domain/listLine';
import { useRemoveListLines } from '#features/shoppingList/offline/listWrites';
import { requirePlatform } from '#platform/install';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';
import { t } from '#i18n';

type Lines = readonly Pick<ShoppingListLine, 'id'>[];

interface UseShoppingListActionsOptions {
  currentListId: string | undefined;
  unpurchasedItems: Lines;
  purchasedItems: Lines;
  toggleItem: (itemId: string) => Promise<unknown>;
  removeItem: (itemId: string) => Promise<boolean>;
}

// Module-level: their try bodies would otherwise bail the hook out of the
// React Compiler.
async function executeTogglePurchase(
  toggleItem: (itemId: string) => Promise<unknown>,
  itemId: string,
): Promise<void> {
  try {
    requirePlatform('haptics').selection();
    await toggleItem(itemId);
    Telemetry.trackEvent('toggle_item_purchase_success');
  } catch (error) {
    Telemetry.trackError(
      error instanceof Error ? error : 'Failed to toggle item purchase',
      { component: 'ShoppingListMain', operation: 'togglePurchase' },
    );
    toastService.error(t('toasts.itemToggleFailed'));
  }
}

async function executeDeleteItem(
  removeItem: (itemId: string) => Promise<boolean>,
  itemId: string,
): Promise<void> {
  try {
    requirePlatform('haptics').warning();
    // A refusal is reported by `removeItem` itself; only a removal that took
    // effect counts as a success.
    if (await removeItem(itemId)) Telemetry.trackEvent('delete_item_success');
  } catch (error) {
    Telemetry.trackError(
      error instanceof Error ? error : 'Failed to delete item',
      { component: 'ShoppingListMain', operation: 'deleteItem' },
    );
    toastService.error(t('errors.deleteItemFailed'));
  }
}

async function executeClearItems(clear: () => Promise<boolean>): Promise<void> {
  try {
    requirePlatform('haptics').warning();
    await clear();
  } catch {
    toastService.error(t('shoppingListScreens.failedToClear'));
  }
}

/**
 * Each action fires its own haptic, so every control that runs it gives the
 * same feedback, and a clear with nothing to remove gives none.
 */
export function useShoppingListActions({
  currentListId,
  unpurchasedItems,
  purchasedItems,
  toggleItem,
  removeItem,
}: UseShoppingListActionsOptions) {
  const handleTogglePurchase = async (itemId: string) => {
    Telemetry.trackEvent('toggle_item_purchase', { item_id: itemId });
    await executeTogglePurchase(toggleItem, itemId);
  };

  const handleDeleteItem = async (itemId: string) => {
    Telemetry.trackEvent('delete_item', { item_id: itemId });
    await executeDeleteItem(removeItem, itemId);
  };

  const { removeLines } = useRemoveListLines();
  // A second tap before the first clear renders would send it again.
  const clearing = useRef(false);
  const clear = async (lines: Lines) => {
    if (!currentListId || lines.length === 0 || clearing.current) return;
    clearing.current = true;
    await executeClearItems(() =>
      removeLines(
        currentListId,
        lines.map(line => line.id),
      ),
    );
    clearing.current = false;
  };

  const handleClearAllPurchased = () => clear(purchasedItems);
  const handleClearAllShopping = () => clear(unpurchasedItems);

  return {
    handleTogglePurchase,
    handleDeleteItem,
    handleClearAllPurchased,
    handleClearAllShopping,
  };
}
