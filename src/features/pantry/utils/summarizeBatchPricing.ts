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
   * The newest priced purchase: what it cost, in its own currency (a batch
   * bought abroad keeps it), and when. Stock a count found was not bought.
   */
  lastPurchase: {
    /** Its day: a receipt's printed one, else when it was made. */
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
  const [newest] = batches
    .flatMap(batch =>
      batch.purchasedOn !== null && isPriced(batch)
        ? [{ ...batch, date: batch.purchasedOn }]
        : [],
    )
    // Instants, not strings: '.500Z' sorts below 'Z' lexicographically.
    .sort(
      (a, b) =>
        Date.parse(b.date) - Date.parse(a.date) ||
        Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );

  return {
    isAveraged: priced.length > 1,
    isRateDiluted: priced.length > 0 && priced.length < active.length,
    lastPurchase: newest
      ? { date: newest.date, totalCost: newest.totalCost }
      : null,
  };
}
