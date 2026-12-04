import { decodeRow } from '#replica/rowTables';
import { SHOPPING_LIST_ITEM_TABLE } from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';

/** What a tick reads of its line before sending: the lock and the state. */
export interface LineSnapshot {
  version: number;
  isPurchased: boolean;
}

/** Reads a line as the device holds it, as the screen shows it. */
export function useLineSnapshot(): (itemId: string) => LineSnapshot | null {
  const rows = heldReplica();
  return itemId => {
    const [held] =
      rows?.read(
        `SELECT * FROM ${SHOPPING_LIST_ITEM_TABLE.name} WHERE id = ?`,
        [itemId],
      ) ?? [];
    if (!held) return null;
    const line = decodeRow(SHOPPING_LIST_ITEM_TABLE, held);
    return { version: line.version, isPurchased: line.isPurchased };
  };
}
