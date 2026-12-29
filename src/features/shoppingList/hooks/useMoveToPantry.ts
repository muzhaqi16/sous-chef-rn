import type { SheetLine } from '#entities/shoppingList/domain/listLine';
import type { MoveToPantryInput } from '#features/shoppingList/domain/moveToPantry';
import { useStockMessage } from '#features/catalog/hooks/useStockMessage';
import { Telemetry } from '#services/telemetry';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { generateEntityId } from '#utils/generateEntityId';
import { todayKey } from '#utils/dateUtils';
import { emitTutorialEvent } from '#domain/tutorialEvents';
import {
  moveShoppingItemToPantryWrite,
  moveToPantryInputs,
} from '#features/shoppingList/offline/localWrites';
import {
  movedAmountInput,
  movedPriceInput,
  movedProfileInput,
} from '#features/shoppingList/offline/lineInputs';
import { useListCurrency } from '#features/shoppingList/hooks/useListCurrency';
import { usePreferredCurrency } from '#hooks/settings/useMoney';

interface UseMoveToPantryOptions {
  currentListId: string | undefined;
  onSuccess?: () => void;
}

export function useMoveToPantry({
  currentListId,
  onSuccess,
}: UseMoveToPantryOptions) {
  const { t } = useTranslation('shoppingList');
  // A price paid off the list is in the list's currency, as the server records it.
  const listCurrency = useListCurrency(currentListId);
  const preferred = usePreferredCurrency();
  const { tellAdded } = useStockMessage();
  const move = useLocalWrite(moveShoppingItemToPantryWrite, {
    fallback: t('errors.moveToPantryFailedRetry'),
  });

  /**
   * Move a shopping list item to the pantry (local-first) under a pantry row id
   * minted here as `input.pantryItemId`, so cache and server share one entity.
   */
  const moveToPantry = async (
    item: SheetLine,
    input: MoveToPantryInput,
  ): Promise<boolean> => {
    const pantryItemId = generateEntityId();
    const totalCost =
      input.totalCost === undefined
        ? undefined
        : { amount: input.totalCost, currencyCode: listCurrency ?? preferred };
    const inputs = moveToPantryInputs({ item, ...input, totalCost });

    // Read when the user acts, so a default expiry counts from the day of the
    // move, not the day a queued replay syncs.
    const today = todayKey();
    const settled = await tellAdded(
      { id: pantryItemId, expiresOn: input.expiresOn ?? null },
      () =>
        move.send(
          {
            input: {
              id: item.id,
              pantryId: input.pantryId,
              pantryItemId,
              stockAmount: movedAmountInput(input),
              measurementProfile: movedProfileInput(input),
              storageState: input.storageState,
              expiresOn: input.expiresOn,
              today,
              shouldRemoveFromList: input.shouldRemoveFromList,
              totalPrice: movedPriceInput(totalCost),
              notes: input.notes,
            },
          },
          inputs,
        ),
    );
    // Not `onCompleted`, which a refusal's answer fires too.
    if (settled.status === 'failed') return false;
    onSuccess?.();

    Telemetry.trackEvent('shopping_item_moved_to_pantry', {
      shopping_list_id: currentListId,
      pantry_id: input.pantryId,
      remove_from_list: input.shouldRemoveFromList,
    });
    emitTutorialEvent('list.movedToPantry');

    return true;
  };

  return { moveToPantry };
}
