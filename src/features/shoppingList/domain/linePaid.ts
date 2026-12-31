import type { LinePurchase } from '#entities/shoppingList/domain/listLine';
import {
  lineTotal,
  unitPriceBesideTotal,
} from '#entities/shoppingList/domain/purchasePrice';

/** What a bought line cost, in one currency. */
export interface LinePaid {
  readonly total: number;
  /** What one of its unit cost, where that says more than the total. */
  readonly perUnit: number | null;
  readonly currencyCode: string;
}

/**
 * The total paid for a line, which the API records per unit; null for a line
 * not bought, or bought with no price or amount stated.
 */
export function linePaid(
  {
    isPurchased,
    purchasedPrice,
    purchasedQuantity,
  }: Pick<LinePurchase, 'isPurchased' | 'purchasedPrice' | 'purchasedQuantity'>,
  decimalsOf: (currencyCode: string) => number | undefined,
): LinePaid | null {
  if (!isPurchased || !purchasedPrice || purchasedQuantity === null) {
    return null;
  }
  const { amount, currencyCode } = purchasedPrice;
  return {
    total: lineTotal(amount, purchasedQuantity, decimalsOf(currencyCode)),
    perUnit: unitPriceBesideTotal(amount, purchasedQuantity),
    currencyCode,
  };
}
