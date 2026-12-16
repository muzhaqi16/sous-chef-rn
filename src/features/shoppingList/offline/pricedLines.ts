import { and, eq, isNull, or } from 'drizzle-orm';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { resolveCurrency } from '#domain/money';
import { moneyOf } from '#entities/currency/moneyData';
import { estimatedPriceOf } from '#entities/shoppingList/listedLine';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  shoppingListItemRows,
  shoppingListRows,
} from '#entities/shoppingList/listRows.generated';

/** What a list's unbought lines cost, summed in one currency. */
export interface PricedLines {
  /** The list's currency, else the account's: the one the sum is in. */
  readonly currency: string;
  readonly sum: number;
  readonly pricedLines: number;
  readonly lines: number;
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
    .select({ currencyCode: shoppingListRows.currencyCode })
    .from(shoppingListRows)
    .where(eq(shoppingListRows.id, listId))
    .get();
  if (!list) return null;
  const currency = resolveCurrency(list.currencyCode, preferred);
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
    const price =
      estimatedPriceOf(line.priceEstimate) ??
      (line.suggestedPrice && moneyOf(line.suggestedPrice.price.money));
    if (price?.currencyCode !== currency) continue;
    pricedLines += 1;
    sum += price.amount * (line.quantity?.value ?? 1);
  }
  return { currency, sum, pricedLines, lines: unbought.length };
}

/** The held list's unbought lines priced, live; null until the device holds it. */
export function usePricedLines(
  listId: string | null | undefined,
  preferred: string,
): PricedLines | null {
  return useTableRead(
    heldReplica(),
    [SHOPPING_LIST_ITEM_TABLE.name, SHOPPING_LIST_TABLE.name],
    `cost-to-go:${listId ?? ''}:${preferred}`,
    store => (listId ? pricedLinesOf(store, listId, preferred) : null),
    null,
  );
}
