import { eq } from 'drizzle-orm';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { resolveCurrency } from '#domain/money';
import { moneyOf } from '#entities/currency/moneyData';
import { boughtQuantity } from '#entities/shoppingList/domain/listLine';
import { estimatedPriceOf } from '#entities/shoppingList/listedLine';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  shoppingListItemRows,
  shoppingListRows,
  type ShoppingListItemRow,
} from '#entities/shoppingList/listRows.generated';

/** What a list's lines cost, summed in one currency. */
export interface PricedLines {
  /** The list's currency, else the account's: the one the sum is in. */
  readonly currency: string;
  /** Over the lines not yet bought. */
  readonly sum: number;
  readonly pricedLines: number;
  readonly lines: number;
  /** What the bought lines cost; null while none says. */
  readonly spent: number | null;
}

/** What a bought line cost; null for one with no price paid in `currency`. */
function paidFor(
  { purchaseInfo, quantity }: ShoppingListItemRow,
  currency: string,
): number | null {
  const { unitPrice, purchasedQuantity } = purchaseInfo;
  const price = unitPrice && moneyOf(unitPrice.money);
  if (price?.currencyCode !== currency) return null;
  return (
    price.amount * boughtQuantity(purchasedQuantity?.value, quantity?.value)
  );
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
  const held = db
    .select()
    .from(shoppingListItemRows)
    .where(eq(shoppingListItemRows.listId, listId))
    .all();
  const unbought = held.filter(line => !line.isPurchased);
  const paid = held.flatMap(line =>
    line.isPurchased ? paidFor(line, currency) ?? [] : [],
  );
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
  return {
    currency,
    sum,
    pricedLines,
    lines: unbought.length,
    spent:
      paid.length === 0 ? null : paid.reduce((total, one) => total + one, 0),
  };
}

/** The held list's lines priced, live; null until the device holds it. */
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
