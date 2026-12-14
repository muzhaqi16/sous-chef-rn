import type { Money } from '#domain/money';
import type { DecimalsOf } from '#hooks/settings/useMoney';
import { formatCurrency } from '#utils/formatters/number';
import { lineTotal } from '#entities/shoppingList/domain/purchasePrice';

/**
 * What a line still to buy costs at its suggested price, which is per one
 * unit; none when it rounds to nothing in its currency, as nothing is free.
 */
export const suggestedLineCost = (
  price: Money | null | undefined,
  quantity: number,
  decimalsOf: DecimalsOf,
): string | null => {
  if (!price?.currencyCode) return null;
  const decimalPlaces = decimalsOf(price.currencyCode);
  const total = lineTotal(price.amount, quantity);
  if (Math.round(total * 10 ** (decimalPlaces ?? 2)) === 0) return null;
  return formatCurrency(total, price.currencyCode, decimalPlaces);
};
