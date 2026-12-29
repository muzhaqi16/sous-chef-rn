import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';
import { lineTotal } from '#entities/shoppingList/domain/purchasePrice';

type Priced = Pick<PantryItemBatch, 'unitPrice' | 'totalPrice'>;
type Bought = Priced & Pick<PantryItemBatch, 'purchasedOn' | 'createdAt'>;

/**
 * A batch recorded at 0.00 is priced at zero, not unpriced; one whose amount
 * nobody stated has its total and no price per unit.
 */
export const isPriced = ({ unitPrice, totalPrice }: Priced): boolean =>
  unitPrice !== null || totalPrice !== null;

/**
 * The newest priced purchase, by when it was bought, so an old receipt
 * confirmed late doesn't pass for the latest. Stock a count found was not
 * bought.
 */
export function lastPurchaseOf<T extends Bought>(
  batches: readonly T[],
): (T & { readonly purchasedOn: string }) | null {
  const [newest = null] = batches
    .flatMap(batch =>
      batch.purchasedOn !== null && isPriced(batch)
        ? [{ ...batch, purchasedOn: batch.purchasedOn }]
        : [],
    )
    // Instants, not strings: '.500Z' sorts below 'Z' lexicographically.
    .sort(
      (a, b) =>
        Date.parse(b.purchasedOn) - Date.parse(a.purchasedOn) ||
        Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
  return newest;
}

/**
 * What an amount costs at the price of `last`, `inUnit` stating it in the unit
 * that was bought in. Null where no price per unit is known, it was free or in
 * another currency, or the two units don't compare.
 */
export function totalAsLastTime(
  last: Priced | null,
  inUnit: (unitId: string) => number | null,
  currency: string,
  decimalPlaces?: number,
): number | null {
  if (!last?.unitPrice) return null;
  const { money, per } = last.unitPrice;
  const bought = inUnit(per.unitId);
  if (money.currencyCode !== currency || !bought) return null;
  return lineTotal(money.amount / per.quantity, bought, decimalPlaces) || null;
}
