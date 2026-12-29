import type { Money } from '#domain/money';
import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';
import { isPriced, lastPurchaseOf } from '#features/pantry/domain/lastPurchase';

type Priced = Pick<
  PantryItemBatch,
  'status' | 'unitPrice' | 'totalPrice' | 'purchasedOn' | 'createdAt'
>;

/** What the batches say ABOUT the item's own money fields, never a substitute. */
export interface BatchPricingSummary {
  /** Several prices back the rate, so it is a blend, not a price paid. */
  isAveraged: boolean;
  /**
   * Some remaining stock has no recorded cost. `PantryItem.totalCost` covers
   * only the priced part while its `unitCost` spreads it over ALL units, so the
   * rate reads below anything actually paid — don't show it as a price.
   */
  isRateDiluted: boolean;
  /**
   * The newest priced purchase: what it cost, in its own currency (a batch
   * bought abroad keeps it), and when. Stock a count found was not bought.
   */
  lastPurchase: {
    /** Its day: a receipt's printed one, else when it was made. */
    date: string;
    totalPrice: Money | null;
  } | null;
}

/** What a batch was bought at, alike for two of one purchase. */
const priceOf = ({ unitPrice, totalPrice }: Priced): string => {
  const { money, per } = unitPrice ?? { money: totalPrice, per: null };
  return [
    money?.amount,
    money?.currencyCode,
    per?.quantity,
    per?.unitId,
  ].join();
};

/**
 * `PantryItem.unitCost`/`totalCost` are the server's, derived from these same
 * batches — read them rather than re-deriving, since a weight-tracked batch's
 * `unitCostBasis` prices its remaining contents rather than its quantity.
 */
export function summarizeBatchPricing(
  batches: readonly Priced[],
): BatchPricingSummary {
  const active = batches.filter(b => b.status === 'ACTIVE');
  const priced = active.filter(isPriced);

  // ALL batches, not just active: consuming the newest would otherwise walk
  // this back to an older acquisition.
  const last = lastPurchaseOf(batches);

  return {
    isAveraged: new Set(priced.map(priceOf)).size > 1,
    isRateDiluted: priced.length > 0 && priced.length < active.length,
    lastPurchase: last && {
      date: last.purchasedOn,
      totalPrice: last.totalPrice,
    },
  };
}
