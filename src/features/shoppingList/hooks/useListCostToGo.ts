import { heldReplica } from '#replica/heldReplica';
import { and, eq, isNull, or } from 'drizzle-orm';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { resolveCurrency } from '#domain/money';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  shoppingListItemRows,
  shoppingListRows,
  type ShoppingListItemRow,
} from '#entities/shoppingList/listRows.generated';
import type { FormatCurrency } from '#domain/money';

/**
 * What a list's unbought lines will cost: each one's estimate, else its
 * suggestion. `total` is null when no unbought line has a price.
 */
export interface ListCostToGo {
  total: ShoppingListItemRow['priceEstimate']['estimated'];
  pricedLines: number;
  lines: number;
}

interface PricedLines {
  /** The list's currency, else the account's: the one the sum is in. */
  currency: string;
  sum: number;
  pricedLines: number;
  lines: number;
}

/**
 * The API's rule over the held lines not yet bought: each one's estimated
 * price, else its suggested price, times its quantity (1 when unset). A price
 * in another currency than the list's is left out, as an unpriced line is.
 */
function pricedLinesOf(
  store: RowStore,
  listId: string,
  preferred: string,
): PricedLines | null {
  const db = rowDb(store);
  const list = db
    .select({ currency: shoppingListRows.currency })
    .from(shoppingListRows)
    .where(eq(shoppingListRows.id, listId))
    .get();
  if (!list) return null;
  const currency = resolveCurrency(list.currency, preferred);
  const unbought = db
    .select()
    .from(shoppingListItemRows)
    .where(
      and(
        eq(shoppingListItemRows.listId, listId),
        or(
          eq(shoppingListItemRows.isPurchased, false),
          isNull(shoppingListItemRows.isPurchased),
        ),
      ),
    )
    .all();
  let sum = 0;
  let pricedLines = 0;
  for (const line of unbought) {
    const price = line.priceEstimate.estimated ?? line.suggestedPrice?.price;
    if (price?.currencyCode !== currency) continue;
    pricedLines += 1;
    sum += price.amount * (line.quantity ?? 1);
  }
  return { currency, sum, pricedLines, lines: unbought.length };
}

/**
 * The list's cost to go from the held lines, as the server sums it, so it
 * shows offline and moves with each tick; null until the device holds the
 * list. The amount shows at its currency's places.
 */
export function useListCostToGo(
  listId: string | null | undefined,
): ListCostToGo | null {
  const preferred = usePreferredCurrency();
  const priced = useTableRead(
    heldReplica(),
    [SHOPPING_LIST_ITEM_TABLE.name, SHOPPING_LIST_TABLE.name],
    `cost-to-go:${listId ?? ''}:${preferred}`,
    store => (listId ? pricedLinesOf(store, listId, preferred) : null),
    null,
  );
  if (!priced) return null;
  return {
    // Null when no line counted is priced, so an unknown cost never reads 0.
    total:
      priced.pricedLines === 0
        ? null
        : {
            __typename: 'CurrencyAmount',
            amount: priced.sum,
            currencyCode: priced.currency,
          },
    pricedLines: priced.pricedLines,
    lines: priced.lines,
  };
}

/** The cost to go as money, or null when nothing is priced. */
export const formatCostToGo = (
  cost: ListCostToGo,
  format: FormatCurrency,
): string | null =>
  cost.total ? format(cost.total.amount, cost.total.currencyCode) : null;
