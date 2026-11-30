import { decodeRow } from '#apollo/rowStore/rowTables';
import type { RowStore } from '#apollo/rowStore/rowStore';
import { useRowRead } from '#apollo/rowStore/useLiveRows';
import {
  SHOPPING_LIST_ITEM_TABLE,
  type ShoppingListItemRow,
} from './listRows.generated';
import { heldListRowStore } from './listRowStore';

const readLine = (store: RowStore, id: string): ShoppingListItemRow | null => {
  const [row] = store.read(
    `SELECT * FROM ${SHOPPING_LIST_ITEM_TABLE.name} WHERE id = ?`,
    [id],
  );
  return row ? decodeRow(SHOPPING_LIST_ITEM_TABLE, row) : null;
};

/** One line as the row store holds it; renders again only when it changes. */
export const useListLine = (id: string | null): ShoppingListItemRow | null =>
  useRowRead(
    heldListRowStore(),
    SHOPPING_LIST_ITEM_TABLE.name,
    id,
    readLine,
    null,
  );
