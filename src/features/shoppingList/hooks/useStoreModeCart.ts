import { useTranslation } from '#i18n';
import { Telemetry } from '#services/telemetry';
import { firstNonBlank } from '#domain/firstNonBlank';
import { useRowListLines } from '#features/shoppingList/offline/useRowListLines';
import {
  matchScannedLine,
  type ScannedProductRef,
} from '#features/shoppingList/utils/matchScannedLine';
import { usePurchaseListLine } from '#features/shoppingList/offline/listWrites';
import { unitPriceFromTotal } from '#entities/shoppingList/domain/purchasePrice';
import type { PurchaseAmountItem } from './usePurchaseAmountModal';
import type {
  BoughtProduct,
  PurchaseStore,
} from '#entities/shoppingList/domain/purchase';
import { useListCurrency } from './useListCurrency';
import { unitLabel } from '#utils/formatQuantity';

/** What the price sheet took. */
export interface SheetPurchase {
  readonly quantity: number;
  readonly totalPrice: number | null;
  /** The store picked for this item alone. */
  readonly picked: PurchaseStore | null;
}

/**
 * Store mode's cart for a scanned product: the list line it fulfils and how to
 * tick it. The lines come from what store mode already holds, so a shelf with
 * no signal still matches.
 */
export function useStoreModeCart(
  listId: string | undefined,
  scanned: ScannedProductRef & { variationId?: string },
) {
  const { t } = useTranslation('shoppingList');
  // The lines the device holds, so a shelf with no signal still matches.
  const rows = useRowListLines(listId ?? null);
  const recordsIn = useListCurrency(listId);
  const { markBought, recordPurchase } = usePurchaseListLine();

  const match = matchScannedLine(
    rows.state.unpurchased.items,
    rows.state.purchased.items,
    scanned,
  );
  const open = match && !match.inCart ? match.line : null;

  // The tick records the price on the product scanned, at its barcode's pack,
  // even when the line names a concept above it.
  const bought: BoughtProduct = scanned.variationId
    ? { variationId: scanned.variationId }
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
        unitName: firstNonBlank(unitLabel(open.unit), open.unitLabel) ?? null,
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
    tick: async (lineId: string, paid: SheetPurchase | null) => {
      const ticked = await (paid
        ? recordPurchase(
            lineId,
            {
              purchasedQuantity: paid.quantity,
              // The sheet takes the total; the API stores per unit.
              purchasedPrice: unitPriceFromTotal(
                paid.totalPrice,
                paid.quantity,
              ),
              picked: paid.picked,
            },
            bought,
          )
        : markBought(lineId, bought));
      if (ticked) {
        Telemetry.trackEvent('store_mode_item_ticked', { via: 'scan' });
      }
      return ticked;
    },
  };
}
