import type { FormatCurrency, Money } from '#domain/money';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import { usePricedLines } from '#features/shoppingList/offline/pricedLines';

/**
 * What a list's unbought lines will cost: each one's estimate, else its
 * suggestion. `total` is null when no unbought line has a price.
 */
export interface ListCostToGo {
  total: Money | null;
  pricedLines: number;
  lines: number;
  /** What its bought lines cost; null while none says. */
  spent: Money | null;
}

/**
 * The list's cost to go from the held lines, as the server sums it, so it
 * shows offline and moves with each tick; null until the device holds the
 * list. The amount shows at its currency's places.
 */
export function useListCostToGo(
  listId: string | null | undefined,
): ListCostToGo | null {
  const priced = usePricedLines(listId, usePreferredCurrency());
  if (!priced) return null;
  return {
    // Null when no line counted is priced, so an unknown cost never reads 0.
    total:
      priced.pricedLines === 0
        ? null
        : { amount: priced.sum, currencyCode: priced.currency },
    pricedLines: priced.pricedLines,
    lines: priced.lines,
    spent:
      priced.spent === null
        ? null
        : { amount: priced.spent, currencyCode: priced.currency },
  };
}

/** The cost to go as money, or null when nothing is priced. */
export const formatCostToGo = (
  cost: ListCostToGo,
  format: FormatCurrency,
): string | null =>
  cost.total ? format(cost.total.amount, cost.total.currencyCode) : null;
