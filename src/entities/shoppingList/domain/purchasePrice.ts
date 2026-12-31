/**
 * The list's per-unit prices (`estimatedPrice`, `purchasedPrice`) are recorded
 * as `total = price × quantity`, while Mark Purchased and the move sheet ask
 * for the TOTAL paid. The conversion between the two lives here.
 */

/**
 * Deliberately NOT rounded to cents: the server rounds the product, not the
 * factor, so 10/3 × 3 records 10.00 where a rounded 3.33 × 3 records 9.99.
 */
export const unitPriceFromTotal = (
  total: number | null,
  quantity: number,
): number | null => {
  if (total == null) return null;
  return quantity > 0 ? total / quantity : total;
};

/**
 * A per-unit price times the line's quantity (a line with none counts once),
 * to its currency's `decimalPlaces` as the API records it: 3 × 333.33 yen is
 * 1000, and 4.99 × 3 is 14.97, not 14.969999999999999.
 */
export const lineTotal = (
  unitPrice: number,
  quantity: number,
  decimalPlaces = 2,
): number => {
  const total = quantity > 0 ? unitPrice * quantity : unitPrice;
  const coins = 10 ** decimalPlaces;
  return Math.round(total * coins) / coins;
};

export const totalFromUnitPrice = (
  unitPrice: number | null,
  quantity: number,
  decimalPlaces?: number,
): number | null =>
  unitPrice == null ? null : lineTotal(unitPrice, quantity, decimalPlaces);

/** A recorded per-unit price, or null where it is the total (quantity 1). */
export const unitPriceBesideTotal = <TPrice>(
  unitPrice: TPrice | null,
  quantity: number | null,
): TPrice | null => (quantity !== null && quantity !== 1 ? unitPrice : null);

/** A typed total's per-unit split, or null where it is the total (quantity 1). */
export const shownUnitPrice = (
  total: number | null | undefined,
  quantity: number | null,
): number | null =>
  total != null && quantity != null && quantity > 0 && quantity !== 1
    ? unitPriceFromTotal(total, quantity)
    : null;
