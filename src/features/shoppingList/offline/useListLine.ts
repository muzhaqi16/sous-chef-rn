import { eq } from 'drizzle-orm';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useRowRead } from '#replica/useLiveRows';
import {
  SHOPPING_LIST_ITEM_TABLE,
  shoppingListItemRows,
  type ShoppingListItemRow,
} from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';

const readLine = (store: RowStore, id: string): ShoppingListItemRow | null =>
  rowDb(store)
    .select()
    .from(shoppingListItemRows)
    .where(eq(shoppingListItemRows.id, id))
    .get() ?? null;

/** One line as the row store holds it; renders again only when it changes. */
export const useListLine = (id: string | null): ShoppingListItemRow | null =>
  useRowRead(heldReplica(), SHOPPING_LIST_ITEM_TABLE.name, id, readLine, null);
