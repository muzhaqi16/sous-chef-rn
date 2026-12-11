import { and, eq } from 'drizzle-orm';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import {
  shoppingListItemRows,
  shoppingListRows,
  type ShoppingListRow,
} from '#entities/shoppingList/listRows.generated';

/** A list's row as the device holds it, as a write reads its lock before sending. */
export function readListRow(listId: string): ShoppingListRow | null {
  const store = heldReplica();
  return store
    ? rowDb(store)
        .select()
        .from(shoppingListRows)
        .where(eq(shoppingListRows.id, listId))
        .get() ?? null
    : null;
}

/** Whether the list shows the line among what is left to buy. */
export function isListedToBuy(listId: string, lineId: string): boolean {
  const store = heldReplica();
  return (
    !!store &&
    rowDb(store)
      .select({ id: shoppingListItemRows.id })
      .from(shoppingListItemRows)
      .where(
        and(
          eq(shoppingListItemRows.id, lineId),
          eq(shoppingListItemRows.listId, listId),
          eq(shoppingListItemRows.isPurchased, false),
        ),
      )
      .get() !== undefined
  );
}
