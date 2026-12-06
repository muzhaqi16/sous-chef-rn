import { and, asc, eq, inArray } from 'drizzle-orm';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import type { ConnectionData } from '#hooks/utils/useConnectionData';
import type { ShoppingListItemNode } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  shoppingListItemRows,
  shoppingListRows,
  type ShoppingListItemRow,
} from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';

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

/** A list's tab: its lines, and each line's node with the row version it was read at. */
interface TabRead {
  listId: string | null;
  lines: ShoppingListItemNode[];
  kept: ReadonlyMap<string, KeptNode>;
}

const NO_TAB: TabRead = { listId: null, lines: [], kept: new Map() };

const inTab = (listId: string, bought: boolean) =>
  and(
    eq(shoppingListItemRows.listId, listId),
    eq(shoppingListItemRows.isPurchased, bought),
  );

const IN_ORDER = [
  asc(shoppingListItemRows.sortOrder),
  asc(shoppingListItemRows.id),
];

const versionOf = (store: RowStore, id: string) =>
  store.rowVersion(SHOPPING_LIST_ITEM_TABLE.name, id);

/** Every line of the tab, read whole in one pass over its index. */
const readEveryLine = (store: RowStore, listId: string, bought: boolean) => {
  const kept = new Map<string, KeptNode>();
  const lines = rowDb(store)
    .select()
    .from(shoppingListItemRows)
    .where(inTab(listId, bought))
    .orderBy(...IN_ORDER)
    .all()
    .map(line => {
      const node = listNodeOf(line);
      kept.set(line.id, { version: versionOf(store, line.id), node });
      return node;
    });
  return { lines, kept };
};

/** The tab's lines in order, reading whole only those whose row changed. */
const readChangedLines = (
  store: RowStore,
  listId: string,
  bought: boolean,
  held: ReadonlyMap<string, KeptNode>,
) => {
  const db = rowDb(store);
  const order = db
    .select({ id: shoppingListItemRows.id })
    .from(shoppingListItemRows)
    .where(inTab(listId, bought))
    .orderBy(...IN_ORDER)
    .all()
    .map(({ id }) => ({ id, version: versionOf(store, id) }));
  const changed = order
    .filter(({ id, version }) => held.get(id)?.version !== version)
    .map(({ id }) => id);
  if (changed.length === order.length) {
    return readEveryLine(store, listId, bought);
  }
  const read = new Map(
    (changed.length === 0
      ? []
      : db
          .select()
          .from(shoppingListItemRows)
          .where(inArray(shoppingListItemRows.id, changed))
          .all()
    ).map(line => [line.id, listNodeOf(line)]),
  );
  const kept = new Map<string, KeptNode>();
  const lines: ShoppingListItemNode[] = [];
  for (const { id, version } of order) {
    const node = read.get(id) ?? held.get(id)?.node;
    if (!node) continue;
    kept.set(id, { version, node });
    lines.push(node);
  }
  return { lines, kept };
};

// As Apollo keeps an unchanged entity's object: a line's node stays the same
// object while its row has not changed, and a tab its read while none of its
// lines did, so a tick renders only what it moved.
const readTab = (
  store: RowStore,
  listId: string,
  bought: boolean,
  previous: TabRead | undefined,
): TabRead => {
  const held = previous?.listId === listId ? previous.kept : undefined;
  const { lines, kept } =
    held && held.size > 0
      ? readChangedLines(store, listId, bought, held)
      : readEveryLine(store, listId, bought);
  const unchanged =
    previous?.listId === listId &&
    previous.lines.length === lines.length &&
    previous.lines.every((node, index) => node === lines[index]);
  return unchanged ? previous : { listId, lines, kept };
};

const holds = (store: RowStore, listId: string) =>
  rowDb(store)
    .select({ id: shoppingListRows.id })
    .from(shoppingListRows)
    .where(eq(shoppingListRows.id, listId))
    .get() !== undefined;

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

/** Not an answer: a list the device does not hold, while the server is out of reach. */
const NOT_HELD_OFFLINE = new Error('The device does not hold this list');

/**
 * The list's lines from the row store, in the shape `usePaginatedShoppingItems`
 * returns. A list the store does not hold yet is loading while the server can
 * be reached; while it cannot, it fails as offline, never as an empty list.
 */
export function useRowListLines(listId: string | null) {
  const store = heldReplica();
  const offline = useIsApiUnavailable();
  const toBuy = useTableRead(
    store,
    SHOPPING_LIST_ITEM_TABLE.name,
    `lines:${listId ?? ''}:0`,
    (open, previous) =>
      listId ? readTab(open, listId, false, previous) : NO_TAB,
    NO_TAB,
  ).lines;
  const bought = useTableRead(
    store,
    SHOPPING_LIST_ITEM_TABLE.name,
    `lines:${listId ?? ''}:1`,
    (open, previous) =>
      listId ? readTab(open, listId, true, previous) : NO_TAB,
    NO_TAB,
  ).lines;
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
      error:
        !!listId && !!store && !held && offline ? NOT_HELD_OFFLINE : undefined,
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
