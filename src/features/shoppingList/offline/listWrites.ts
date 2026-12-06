/** The list's line writes: each takes ids and values, and reads its lock as it sends. */
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import { settleMutation } from '#apollo/utils/settleMutation';
import { resolveCurrency } from '#domain/money';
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
} from '#graphql/generated/schemaTypes';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import { useTranslation } from '#i18n';
import { heldRow } from '#replica/useRow';
import { startSpan } from '#utils/measureMarks';
import { updateShoppingListItemWrite } from './localWrites';

const purchasedItem = (product: BoughtProduct): PurchasedItemInput =>
  'variationId' in product
    ? { variation: product.variationId }
    : { itemId: product.itemId };

type Tracking = PurchaseTrackingInput & { isPurchased: boolean };

/**
 * Ticking lines off and recording what they cost. Each shows on the line at
 * once and is sent at the version the device holds as it sends; a refusal puts
 * the line back and says why. Each resolves whether the change stands.
 */
export function usePurchaseListLine() {
  const { t } = useTranslation();
  const preferred = usePreferredCurrency();
  const settle = { fallback: t('errors.updateItemFailed') };
  // The server does not hold an update carrying only `purchaseTracking` to its
  // `version`, so a tick replays over a reorder.
  const update = useLocalWrite(updateShoppingListItemWrite, settle);

  const send = async (
    lineId: string,
    tracking: (line: ShoppingListItemRow) => Tracking,
  ): Promise<boolean> => {
    const line = heldRow(SHOPPING_LIST_ITEM_TABLE, lineId);
    if (!line) {
      await settleMutation(
        () => Promise.reject(new UnreadVersionError('ShoppingListItem')),
        { ...settle, document: updateShoppingListItemWrite.document },
      );
      return false;
    }
    const purchaseTracking = tracking(line);
    const inputs: UpdateRowInputs = {
      purchase: {
        listId: line.listId,
        isPurchased: purchaseTracking.isPurchased,
        now: new Date().toISOString(),
      },
    };
    const settled = await update.send(
      { input: { id: lineId, version: line.version, purchaseTracking } },
      inputs,
    );
    // Queued is not a failure: the change stands and replays.
    return settled.status !== 'failed';
  };

  return {
    /** The flag alone: the server refuses amounts beside an un-tick. */
    toggleBought: (lineId: string) =>
      send(lineId, line => {
        const isPurchased = !line.isPurchased;
        startSpan(`${isPurchased ? 'bought' : 'toBuy'}:${lineId}`);
        return { isPurchased };
      }),
    /** Puts a line in the cart and never takes it out, however often it is sent. */
    markBought: (lineId: string, product?: BoughtProduct) =>
      send(lineId, () => {
        startSpan(`bought:${lineId}`);
        return {
          isPurchased: true,
          ...(product && { purchasedItem: purchasedItem(product) }),
        };
      }),
    /** Puts a line in the cart with what was bought, priced in the list's currency. */
    recordPurchase: (
      lineId: string,
      { purchasedQuantity, purchasedPrice }: PurchaseAmounts,
      product?: BoughtProduct,
    ) =>
      send(lineId, line => ({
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
      })),
  };
}
