import { heldReplica } from '#replica/heldReplica';
import { decodeRow } from '#replica/rowTables';
import {
  SHOPPING_LIST_TABLE,
  type ShoppingListRow,
} from '#entities/shoppingList/listRows.generated';

/**
 * A list's row where the replica holds it, as a write reads its lock before
 * sending; null where it does not, so the caller reads Apollo's cache.
 */
export function readListRow(listId: string): ShoppingListRow | null {
  const [held] =
    heldReplica()?.read(
      `SELECT * FROM ${SHOPPING_LIST_TABLE.name} WHERE id = ?`,
      [listId],
    ) ?? [];
  return held ? decodeRow(SHOPPING_LIST_TABLE, held) : null;
}
