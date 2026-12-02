import type {
  MeasurementProfileInput,
  PriceSource,
  ReceiptRefInput,
  StockAmountInput,
  StorageState,
} from '#graphql/generated/schemaTypes';
import type { ShoppingListItemDisplayFragment } from '#features/shoppingList/graphql/shoppingListFragments.generated';
import { Telemetry } from '#services/telemetry';
import { localMoveRow } from '#entities/shoppingList/localMove';
import type { MoveToPantryInputs } from '#entities/shoppingList/localWrites';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { generateEntityId } from '#utils/generateEntityId';
import { todayKey } from '#utils/dateUtils';
import { emitTutorialEvent } from '#domain/tutorialEvents';
import { moveShoppingItemToPantryWrite } from '#features/shoppingList/offline/localWrites';
import { useListCurrency } from '#features/shoppingList/hooks/useListCurrency';
import { usePreferredCurrency } from '#domain/money';

export interface MoveToPantryInput {
  pantryId: string;
  /** What was bought, as stated: the server does any package arithmetic. */
  amount: StockAmountInput;
  /** What one package holds as a count: 10 cans to the case. */
  measurementProfile?: MeasurementProfileInput;
  storageState?: StorageState;
  /** YYYY-MM-DD. */
  expiresOn?: string;
  removeFromList: boolean;
  /** The total paid; the server records it exactly and derives the unit price. */
  totalCost?: number;
  notes?: string;
  /** The receipt it was bought on; its day and store go on the purchase and price. */
  receipt?: ReceiptRefInput;
  priceSource?: PriceSource;
}

interface UseMoveToPantryOptions {
  currentListId: string | undefined;
  onSuccess?: () => void;
}

export function useMoveToPantry({
  currentListId,
  onSuccess,
}: UseMoveToPantryOptions) {
  const { t } = useTranslation();
  // A price paid off the list is in the list's currency, as the server records it.
  const listCurrency = useListCurrency(currentListId);
  const preferred = usePreferredCurrency();
  const move = useLocalWrite(moveShoppingItemToPantryWrite, {
    fallback: t('errors.moveToPantryFailedRetry'),
  });

  /**
   * Move a shopping list item to the pantry (local-first) under a pantry row id
   * minted here as `input.pantryItemId`, so cache and server share one entity.
   */
  const moveToPantry = async (
    item: ShoppingListItemDisplayFragment,
    input: MoveToPantryInput,
  ): Promise<boolean> => {
    const pantryItemId = generateEntityId();
    const totalCost =
      input.totalCost === undefined
        ? undefined
        : { amount: input.totalCost, currencyCode: listCurrency ?? preferred };
    const inputs: MoveToPantryInputs = {
      row: localMoveRow({ item, ...input, totalCost }),
      listId: currentListId,
      now: new Date().toISOString(),
    };

    // Read when the user acts. A queued replay re-dates only the top-level
    // `$today` (`prepareReplay`); `input.today` keeps this day, so a default
    // expiry counts from the day of the move, not the day it syncs.
    const today = todayKey();
    const settled = await move.send(
      {
        today,
        input: {
          shoppingListItemId: item.id,
          pantryId: input.pantryId,
          pantryItemId,
          idempotencyKey: generateEntityId(),
          amount: input.amount,
          measurementProfile: input.measurementProfile,
          storageState: input.storageState,
          expiresOn: input.expiresOn,
          today,
          removeFromList: input.removeFromList,
          totalCost,
          notes: input.notes,
          receipt: input.receipt,
          priceSource: input.priceSource,
        },
      },
      inputs,
    );
    // Not `onCompleted`, which a refusal's answer fires too.
    if (settled.status === 'failed') return false;
    onSuccess?.();

    Telemetry.trackEvent('shopping_item_moved_to_pantry', {
      shopping_list_id: currentListId,
      pantry_id: input.pantryId,
      remove_from_list: input.removeFromList,
    });
    emitTutorialEvent('list.movedToPantry');

    return true;
  };

  return { moveToPantry };
}
