/**
 * The read behind every list copy: `listFromTemplate` and `nextRecurringList`
 * both start from one of these.
 */

import type { CopyableList } from '#features/shoppingList/utils/listFromTemplate';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { decodeRow } from '#replica/rowTables';
import type { CollectionCoverage } from '#utils/connectionUtils';

/** A copy's source: the list only when the device holds every line of it. */
type CopySource =
  | { coverage: 'complete'; list: CopyableList }
  | { coverage: Exclude<CollectionCoverage, 'complete'> };

/**
 * The list a copy starts from, as the device holds it: whole once the feed
 * has read it in full (it holds a position), its lines to buy first. One it
 * holds only part of comes back without its lines: a partial copy is worse
 * than none.
 */
export function readCopyableList(id: string): CopySource {
  const store = heldReplica();
  const [row] =
    store?.read(`SELECT * FROM ${SHOPPING_LIST_TABLE.name} WHERE id = ?`, [
      id,
    ]) ?? [];
  if (!store || !row) return { coverage: 'none' };
  const readInFull =
    store.read('SELECT 1 AS held FROM sync_cursor WHERE scope_id = ?', [id])
      .length > 0;
  if (!readInFull) return { coverage: 'partial' };
  const list = decodeRow(SHOPPING_LIST_TABLE, row);
  const lines = store
    .read(
      `SELECT * FROM ${SHOPPING_LIST_ITEM_TABLE.name} WHERE listId = ? ORDER BY isPurchased, sortOrder, id`,
      [id],
    )
    .map(line => decodeRow(SHOPPING_LIST_ITEM_TABLE, line));
  return {
    coverage: 'complete',
    list: {
      id: list.id,
      name: list.name,
      description: list.description,
      budgetAmount: list.budgetAmount,
      tags: list.tags,
      homeId: list.homeId,
      lines: lines.map(line => ({
        id: line.id,
        itemName: line.itemName,
        quantity: line.quantity,
        quantityInput: line.quantityInput,
        category: line.category,
        notes: line.notes,
        unitName: line.unitName,
        unitId: line.unit?.id,
        itemId: line.item?.id,
        sortOrder: line.sortOrder,
      })),
    },
  };
}
