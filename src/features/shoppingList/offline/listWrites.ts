/** The list's line writes: each takes ids and values, and reads its lock as it sends. */
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import { settleMutation } from '#apollo/utils/settleMutation';
import { resolveCurrency } from '#domain/money';
import type { Aisle } from '#entities/shoppingList/domain/aisle';
import type {
  BoughtProduct,
  PurchaseAmounts,
} from '#entities/shoppingList/domain/purchase';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  type ShoppingListItemRow,
} from '#entities/shoppingList/listRows.generated';
import type { UpdateRowInputs } from '#entities/shoppingList/localWrites';
import type {
  PurchasedItemInput,
  PurchaseTrackingInput,
  UpdateShoppingListItemInput,
} from '#graphql/generated/schemaTypes';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import { useTranslation } from '#i18n';
import { heldRow } from '#replica/useRow';
import { parseFractionalInput } from '#utils/fractionUtils';
import { startSpan } from '#utils/measureMarks';
import { normalizeNumericTextForApi } from '#utils/parseDecimalInput';
import { updateShoppingListItemWrite } from './localWrites';

const purchasedItem = (product: BoughtProduct): PurchasedItemInput =>
  'variationId' in product
    ? { variation: product.variationId }
    : { itemId: product.itemId };

interface LineUpdate {
  input: Omit<UpdateShoppingListItemInput, 'id' | 'version'>;
  inputs: UpdateRowInputs;
}

/**
 * Sends an update of the line as the device holds it at send, its version the
 * lock. Resolves whether the change stands; a line it does not hold fails.
 */
function useLineUpdate(settle: WriteSettle) {
  const update = useLocalWrite(updateShoppingListItemWrite, settle);
  return async (
    lineId: string,
    build: (line: ShoppingListItemRow) => LineUpdate,
  ): Promise<boolean> => {
    const line = heldRow(SHOPPING_LIST_ITEM_TABLE, lineId);
    if (!line) {
      await settleMutation(
        () => Promise.reject(new UnreadVersionError('ShoppingListItem')),
        { ...settle, document: updateShoppingListItemWrite.document },
      );
      return false;
    }
    const { input, inputs } = build(line);
    const settled = await update.send(
      { input: { ...input, id: lineId, version: line.version } },
      inputs,
    );
    // Queued is not a failure: the change stands and replays.
    return settled.status !== 'failed';
  };
}

const tracked = (
  line: ShoppingListItemRow,
  purchaseTracking: PurchaseTrackingInput & { isPurchased: boolean },
): LineUpdate => ({
  input: { purchaseTracking },
  inputs: {
    purchase: {
      listId: line.listId,
      isPurchased: purchaseTracking.isPurchased,
      now: new Date().toISOString(),
    },
  },
});

/**
 * Ticking lines off and recording what they cost. Each shows on the line at
 * once and is sent at the version the device holds as it sends; a refusal puts
 * the line back and says why. Each resolves whether the change stands.
 */
export function usePurchaseListLine() {
  const { t } = useTranslation();
  const preferred = usePreferredCurrency();
  // The server does not hold an update carrying only `purchaseTracking` to its
  // `version`, so a tick replays over a reorder.
  const send = useLineUpdate({ fallback: t('errors.updateItemFailed') });

  return {
    /** The flag alone: the server refuses amounts beside an un-tick. */
    toggleBought: (lineId: string) =>
      send(lineId, line => {
        const isPurchased = !line.isPurchased;
        startSpan(`${isPurchased ? 'bought' : 'toBuy'}:${lineId}`);
        return tracked(line, { isPurchased });
      }),
    /** Puts a line in the cart and never takes it out, however often it is sent. */
    markBought: (lineId: string, product?: BoughtProduct) =>
      send(lineId, line => {
        startSpan(`bought:${lineId}`);
        return tracked(line, {
          isPurchased: true,
          ...(product && { purchasedItem: purchasedItem(product) }),
        });
      }),
    /** Puts a line in the cart with what was bought, priced in the list's currency. */
    recordPurchase: (
      lineId: string,
      { purchasedQuantity, purchasedPrice }: PurchaseAmounts,
      product?: BoughtProduct,
    ) =>
      send(lineId, line =>
        tracked(line, {
          isPurchased: true,
          purchasedQuantity,
          ...(purchasedPrice !== null && {
            purchasedPrice: {
              amount: purchasedPrice,
              currencyCode: resolveCurrency(
                heldRow(SHOPPING_LIST_TABLE, line.listId)?.currency,
                preferred,
              ),
            },
          }),
          ...(product && { purchasedItem: purchasedItem(product) }),
        }),
      ),
  };
}

/**
 * A line's amount and aisle. Each shows on the line at once and is sent at the
 * version the device holds as it sends; a refusal puts it back and says why.
 */
export function useEditListLine() {
  const { t } = useTranslation();
  const sendQuantity = useLineUpdate({
    fallback: t('errors.adjustQuantityFailed'),
  });
  const sendAisle = useLineUpdate({
    fallback: t('shoppingListScreens.serverNotUpdated', {
      action: t('shoppingListScreens.updated'),
    }),
  });

  return {
    /** The amount as typed, in `unitId`, or in the line's own unit with null. */
    setQuantity: (lineId: string, typed: string, unitId: string | null) =>
      sendQuantity(lineId, line => {
        // Separators normalized, fraction preserved: the server parses this
        // string itself and rejects a comma decimal outright.
        const quantityInput = normalizeNumericTextForApi(typed);
        // The RAW text: normalizing is not idempotent on a comma device, and a
        // second pass reads the period it just wrote as thousands grouping.
        const parsed = parseFractionalInput(typed);
        // A figure in another unit waits for the server's line: shown here it
        // would read in the old unit.
        const sameUnit = unitId === null || unitId === line.unit?.id;
        return {
          input: {
            quantity: quantityInput,
            // An omitted unit is left as it is; null would clear it.
            ...(unitId !== null && { unit: { id: unitId } }),
          },
          inputs: {
            fields: sameUnit
              ? { quantityInput, ...(parsed !== null && { quantity: parsed }) }
              : {},
          },
        };
      }),
    /** To `aisle`, or back under its item's aisle with null. */
    moveToAisle: (lineId: string, aisle: Aisle | null) =>
      sendAisle(lineId, line => ({
        input: { storePrefs: { storeDepartmentOverride: aisle } },
        inputs: {
          fields: {
            storeDepartment: aisle ?? line.item?.storeDepartment ?? 'OTHER',
            storeDepartmentOverride: aisle,
          },
        },
      })),
  };
}
