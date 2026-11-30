import { decodeRow } from '#apollo/rowStore/rowTables';
import type { RowStore } from '#apollo/rowStore/rowStore';
import { useTableRead } from '#apollo/rowStore/useLiveRows';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import type { ConnectionData } from '#hooks/utils/useConnectionData';
import type { ShoppingListItemNode } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  type ShoppingListItemRow,
} from './listRows.generated';
import { heldListRowStore } from './listRowStore';

const NO_LINES: ShoppingListItemNode[] = [];

/** A line as the list's own read selects it. */
const listNodeOf = (line: ShoppingListItemRow): ShoppingListItemNode => ({
  __typename: 'ShoppingListItem',
  id: line.id,
  itemName: line.itemName,
  quantity: line.quantity,
  quantityInput: line.quantityInput,
  version: line.version,
  updatedAt: line.updatedAt,
  category: line.category,
  notes: line.notes,
  unitName: line.unitName,
  sortOrder: line.sortOrder,
  storeDepartment: line.storeDepartment,
  storeDepartmentOverride: line.storeDepartmentOverride,
  shoppingList: line.shoppingList,
  purchaseInfo: line.purchaseInfo,
  unit: line.unit,
  priceEstimate: line.priceEstimate,
  suggestedPrice: line.suggestedPrice,
  item: line.item,
});

interface KeptNode {
  version: number;
  node: ShoppingListItemNode;
}

// As Apollo keeps an unchanged entity's object: a line's node stays the same
// object while its row has not changed, and a tab its array while none of its
// lines did, so a tick renders only what it moved.
const keptNodes = new WeakMap<RowStore, Map<string, KeptNode>>();
const keptLists = new WeakMap<RowStore, Map<string, ShoppingListItemNode[]>>();

const keptIn = <T>(
  kept: WeakMap<RowStore, Map<string, T>>,
  store: RowStore,
) => {
  let byKey = kept.get(store);
  if (!byKey) {
    byKey = new Map();
    kept.set(store, byKey);
  }
  return byKey;
};

const readLines = (store: RowStore, listId: string, bought: boolean) => {
  const nodes = keptIn(keptNodes, store);
  const lines = store
    .read(
      `SELECT * FROM ${SHOPPING_LIST_ITEM_TABLE.name} WHERE listId = ? AND isPurchased = ? ORDER BY sortOrder, id`,
      [listId, bought ? 1 : 0],
    )
    .map(row => {
      const id = String(row.id);
      const version = store.rowVersion(SHOPPING_LIST_ITEM_TABLE.name, id);
      const kept = nodes.get(id);
      if (kept?.version === version) return kept.node;
      const node = listNodeOf(decodeRow(SHOPPING_LIST_ITEM_TABLE, row));
      nodes.set(id, { version, node });
      return node;
    });
  const lists = keptIn(keptLists, store);
  const key = `${listId}:${String(bought)}`;
  const previous = lists.get(key);
  if (
    previous?.length === lines.length &&
    previous.every((node, index) => node === lines[index])
  ) {
    return previous;
  }
  lists.set(key, lines);
  return lines;
};

const holds = (store: RowStore, listId: string) =>
  store.read(`SELECT 1 AS held FROM ${SHOPPING_LIST_TABLE.name} WHERE id = ?`, [
    listId,
  ]).length > 0;

const loadMore = async () => {};

/** A whole list's lines as one page, as a list the store holds is whole. */
const pageOf = (
  items: ShoppingListItemNode[],
  loaded: boolean,
): ConnectionData<ShoppingListItemNode> => ({
  items,
  totalCount: loaded ? items.length : undefined,
  hasMore: false,
  isLoadingMore: false,
  loadMore,
  loadMoreError: false,
});

/**
 * The list's lines from the row store, in the shape `usePaginatedShoppingItems`
 * returns. A list the store does not hold yet is loading while the server can
 * be reached, and reads as nothing held while it cannot.
 */
export function useRowListLines(listId: string | null) {
  const store = heldListRowStore();
  const offline = useIsApiUnavailable();
  const toBuy = useTableRead(
    store,
    SHOPPING_LIST_ITEM_TABLE.name,
    `lines:${listId ?? ''}:0`,
    held => (listId ? readLines(held, listId, false) : NO_LINES),
    NO_LINES,
  );
  const bought = useTableRead(
    store,
    SHOPPING_LIST_ITEM_TABLE.name,
    `lines:${listId ?? ''}:1`,
    held => (listId ? readLines(held, listId, true) : NO_LINES),
    NO_LINES,
  );
  const held = useTableRead(
    store,
    SHOPPING_LIST_TABLE.name,
    `held:${listId ?? ''}`,
    open => (listId ? holds(open, listId) : false),
    false,
  );
  const loaded = !!listId && held;
  return {
    state: {
      unpurchased: pageOf(toBuy, loaded),
      purchased: pageOf(bought, loaded),
      loading: !!listId && !held && (!store || !offline),
      error: undefined,
      isTransitioning: false,
    },
    actions: {
      // A held list catches up through the feed, never a read of its own.
      refetch: async () => {
        feedEngine.catchUp();
      },
    },
  };
}
