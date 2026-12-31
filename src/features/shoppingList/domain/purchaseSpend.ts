import {
  addByCurrency,
  resolveCurrency,
  roundedTotal,
  type Money,
} from '#domain/money';
import type { ItemPurchase } from '#entities/shoppingList/domain/purchase';

/**
 * Spend and the average purchase per currency, in order of first appearance.
 * Priced purchases only: a missing price is unknown, not zero, while a recorded
 * zero was entered and counts.
 */
export function purchaseSpend(
  purchases: readonly Pick<ItemPurchase, 'totalPrice'>[],
  preferredCurrency: string,
  decimalsOf: (code: string) => number | undefined,
): { totals: Money[]; averages: Money[] } {
  const paid = purchases.flatMap(({ totalPrice }) =>
    totalPrice
      ? [
          {
            amount: totalPrice.amount,
            currencyCode: resolveCurrency(
              totalPrice.currencyCode,
              preferredCurrency,
            ),
          },
        ]
      : [],
  );
  const totals = addByCurrency(paid);
  const averages = totals.map(({ currencyCode, amount }) => ({
    currencyCode,
    amount: roundedTotal(
      amount / paid.filter(each => each.currencyCode === currencyCode).length,
      decimalsOf(currencyCode),
    ),
  }));
  return { totals, averages };
}
