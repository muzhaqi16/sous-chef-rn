import { heldReplica } from '#replica/heldReplica';
import { decodeRow } from '#replica/rowTables';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  type ShoppingListRow,
} from '#entities/shoppingList/listRows.generated';

/** A list's row as the device holds it, as a write reads its lock before sending. */
export function readListRow(listId: string): ShoppingListRow | null {
  const [held] =
    heldReplica()?.read(
      `SELECT * FROM ${SHOPPING_LIST_TABLE.name} WHERE id = ?`,
      [listId],
    ) ?? [];
  return held ? decodeRow(SHOPPING_LIST_TABLE, held) : null;
}

/** Whether the list shows the line among what is left to buy. */
export const isListedToBuy = (listId: string, lineId: string): boolean =>
  (heldReplica()?.read(
    `SELECT 1 AS held FROM ${SHOPPING_LIST_ITEM_TABLE.name} WHERE id = ? AND listId = ? AND isPurchased = 0`,
    [lineId, listId],
  ).length ?? 0) > 0;
