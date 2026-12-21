import type { Money } from '#domain/money';
import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';

type Priced = Pick<
  PantryItemBatch,
  'status' | 'costPerUnit' | 'totalCost' | 'purchasedOn' | 'createdAt'
>;

/** What the batches say ABOUT the item's own money fields, never a substitute. */
export interface BatchPricingSummary {
  /** Several priced batches back the rate, so it is a blend, not a price paid. */
  isAveraged: boolean;
  /**
   * Some remaining stock has no recorded cost. `PantryItem.totalCost` covers
   * only the priced part while its `unitCost` spreads it over ALL units, so the
   * rate reads below anything actually paid — don't show it as a price.
   */
  isRateDiluted: boolean;
  /**
   * The newest priced batch: what the last acquisition cost, in its own
   * currency (a batch bought abroad keeps it), and when.
   */
  lastPurchase: {
    /** Its purchase's day (a receipt's printed one), else when it was recorded. */
    date: string;
    totalCost: Money | null;
  } | null;
}

/**
 * A batch recorded at 0.00 is priced at zero, not unpriced; one whose amount
 * nobody stated has its total and no price per unit.
 */
const isPriced = (batch: Priced): boolean =>
  batch.costPerUnit != null || batch.totalCost != null;

const acquiredAt = (batch: Priced): string =>
  batch.purchasedOn ?? batch.createdAt;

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
  // this back to an older acquisition. Newest by when it was bought, so an old
  // receipt confirmed late doesn't pass for the latest purchase.
  const acquired = batches.filter(isPriced);
  const newest =
    acquired.length > 0
      ? acquired.reduce((latest, b) => {
          // Instants, not strings: '.500Z' sorts below 'Z' lexicographically.
          const at = Date.parse(acquiredAt(b));
          const latestAt = Date.parse(acquiredAt(latest));
          const later =
            at > latestAt ||
            (at === latestAt &&
              Date.parse(b.createdAt) > Date.parse(latest.createdAt));
          return later ? b : latest;
        })
      : null;

  return {
    isAveraged: priced.length > 1,
    isRateDiluted: priced.length > 0 && priced.length < active.length,
    lastPurchase: newest
      ? {
          date: acquiredAt(newest),
          totalCost: newest.totalCost,
        }
      : null,
  };
}
