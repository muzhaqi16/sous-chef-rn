import { readInRow } from '#apollo/feed/readInRow';
import { useRow } from '#replica/useRow';
import type { ShoppingList } from './domain/shoppingList';
import {
  SHOPPING_LIST_TABLE,
  type ShoppingListRow,
} from './listRows.generated';

const toShoppingList = (row: ShoppingListRow): ShoppingList => ({
  id: row.id,
  name: row.name,
  currency: row.currency,
  tracksPrices: row.priceTracking,
});

/** A list the device holds, live; null until it holds all of it. */
export function useShoppingList(id: string | null): ShoppingList | null {
  const row = useRow(SHOPPING_LIST_TABLE, id);
  return row ? toShoppingList(row) : null;
}

/**
 * A list the person has just come to reach, once the feed reads it in; null
 * when the pass ends without it (offline, or a read that failed).
 */
export async function readInShoppingList(
  id: string,
): Promise<ShoppingList | null> {
  const row = await readInRow(SHOPPING_LIST_TABLE, id);
  return row ? toShoppingList(row) : null;
}
