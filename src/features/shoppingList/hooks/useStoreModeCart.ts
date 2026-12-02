import { skipToken, useQuery } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import { firstNonBlank } from '#utils/firstNonBlank';
import { heldFetchPolicy } from '#hooks/apollo/standDownOptions';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { heldReplica } from '#replica/heldReplica';
import { useRowListLines } from '#features/shoppingList/offline/useRowListLines';
import { GetShoppingListItemsFilteredDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { SHOPPING_ITEMS_PAGE_SIZE } from '#features/shoppingList/hooks/shoppingItemsPage';
import {
  matchScannedLine,
  type ScannedProductRef,
} from '#features/shoppingList/utils/matchScannedLine';
import { useToggleShoppingItem } from './mutations/useToggleShoppingItem';
import { unitPriceFromTotal } from '#entities/shoppingList/purchasePrice';
import type { PurchaseAmountItem } from './usePurchaseAmountModal';
import type { PurchasedItemInput } from '#graphql/generated/schemaTypes';
import { useListCurrency } from './useListCurrency';
import { unitLabel } from '#utils/formatQuantity';

/**
 * Store mode's cart for a scanned product: the list line it fulfils and how to
 * tick it. The lines come from what store mode already holds, so a shelf with
 * no signal still matches.
 */
export function useStoreModeCart(
  listId: string | undefined,
  scanned: ScannedProductRef & { variationId?: string },
) {
  const { t } = useTranslation();
  // Store mode's own entries for the list, read without asking the network:
  // it loaded every line to buy, and a second watcher's fetch would reset them.
  // With the replica open both tabs are the list's rows.
  const onRows = heldReplica() !== null;
  const rows = useRowListLines(onRows ? listId ?? null : null);
  const toBuy = useQuery(
    GetShoppingListItemsFilteredDocument,
    listId && !onRows
      ? {
          variables: {
            id: listId,
            first: SHOPPING_ITEMS_PAGE_SIZE,
            isPurchased: false,
          },
          ...heldFetchPolicy('cache-only'),
        }
      : skipToken,
  );
  const cart = useQuery(
    GetShoppingListItemsFilteredDocument,
    listId && !onRows
      ? {
          variables: {
            id: listId,
            first: SHOPPING_ITEMS_PAGE_SIZE,
            isPurchased: true,
          },
          ...heldFetchPolicy('cache-only'),
        }
      : skipToken,
  );
  useApolloErrorLogger(GetShoppingListItemsFilteredDocument, toBuy.error);
  useApolloErrorLogger(GetShoppingListItemsFilteredDocument, cart.error);
  const recordsIn = useListCurrency(listId);
  // A refused tick re-reads both tabs from the server, as store mode's does.
  const { claimPurchased, recordPurchase } = useToggleShoppingItem({
    listId,
    refetch: async () => {
      if (onRows) await rows.actions.refetch();
      else await Promise.all([toBuy.refetch(), cart.refetch()]);
    },
  });

  const nodes = (data: typeof toBuy.data) =>
    data?.shoppingList?.itemsConnection.edges.map(edge => edge.node) ?? [];
  const match = matchScannedLine(
    onRows ? rows.state.unpurchased.items : nodes(toBuy.data),
    onRows ? rows.state.purchased.items : nodes(cart.data),
    scanned,
  );
  const open = match && !match.inCart ? match.line : null;

  // The tick records the price on the product scanned, at its barcode's pack,
  // even when the line names a concept above it.
  const bought: PurchasedItemInput = scanned.variationId
    ? { variation: scanned.variationId }
    : { itemId: scanned.id };

  // The hint is a bare number, so a suggestion in another currency would read
  // as one in the list's.
  const suggested =
    open?.suggestedPrice?.price.currencyCode === recordsIn
      ? open.suggestedPrice.price.amount
      : null;
  const line: PurchaseAmountItem | null = open
    ? {
        id: open.id,
        itemName: firstNonBlank(open.itemName) ?? t('labels.item'),
        requestedQuantity: open.quantity ?? 1,
        unitName: firstNonBlank(unitLabel(open.unit), open.unitName) ?? null,
        // The price sheet's hint only: a typed estimate, else the suggestion.
        estimatedPrice: open.priceEstimate.estimated?.amount ?? suggested,
      }
    : null;

  return {
    /** The line left to buy that the scan fulfils, as the price sheet shows it. */
    line,
    /** The unit the line counts in; null for a line with none of its own. */
    unit: open?.unit ?? null,
    /** A line for the product is already in the cart. */
    inCart: match?.inCart ?? false,
    /**
     * Puts a line in the cart, never out of it (another member may have
     * ticked it already); with what the price sheet took, records what it cost.
     */
    tick: (
      lineId: string,
      paid: { quantity: number; totalPrice: number | null } | null,
    ) =>
      paid
        ? recordPurchase(
            lineId,
            {
              purchasedQuantity: paid.quantity,
              // The sheet takes the total; the API stores per unit.
              purchasedPrice: unitPriceFromTotal(
                paid.totalPrice,
                paid.quantity,
              ),
            },
            bought,
          )
        : claimPurchased(lineId, bought),
  };
}
