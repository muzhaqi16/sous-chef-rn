import { and, asc, eq, inArray } from 'drizzle-orm';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useIsApiUnavailable } from '#store/useAppStore';
import type { ConnectionData } from '#hooks/utils/useConnectionData';
import type { ListedLine } from '#entities/shoppingList/domain/listLine';
import { toListedLine } from '#entities/shoppingList/listedLine';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  shoppingListItemRows,
  shoppingListRows,
} from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { type UnitIndex, unitIndexIn } from '#entities/unit/unitData';
import { UNIT_TABLE } from '#entities/unit/unitRows.generated';
import { useFeedStalled } from '#hooks/data/feedState';

interface KeptNode {
  version: number;
  node: ListedLine;
}

/** A list's tab: its lines, and each line's node with the row version it was read at. */
interface TabRead {
  listId: string | null;
  lines: ListedLine[];
  kept: ReadonlyMap<string, KeptNode>;
  /** The units its nodes were read against. */
  units?: UnitIndex;
}

const NO_TAB: TabRead = { listId: null, lines: [], kept: new Map() };

const LINE_TABLES = [SHOPPING_LIST_ITEM_TABLE.name, UNIT_TABLE.name];

const inTab = (listId: string, bought: boolean) =>
  and(
    eq(shoppingListItemRows.listId, listId),
    eq(shoppingListItemRows.isPurchased, bought),
  );

const IN_ORDER = [
  asc(shoppingListItemRows.positionKey),
  asc(shoppingListItemRows.id),
];

const versionOf = (store: RowStore, id: string) =>
  store.rowVersion(SHOPPING_LIST_ITEM_TABLE.name, id);

/** Every line of the tab, read whole in one pass over its index. */
const readEveryLine = (
  store: RowStore,
  listId: string,
  bought: boolean,
  units: UnitIndex,
) => {
  const kept = new Map<string, KeptNode>();
  const lines = rowDb(store)
    .select()
    .from(shoppingListItemRows)
    .where(inTab(listId, bought))
    .orderBy(...IN_ORDER)
    .all()
    .map(line => {
      const node = toListedLine(line, units);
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
  units: UnitIndex,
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
    return readEveryLine(store, listId, bought, units);
  }
  const read = new Map(
    (changed.length === 0
      ? []
      : db
          .select()
          .from(shoppingListItemRows)
          .where(inArray(shoppingListItemRows.id, changed))
          .all()
    ).map(line => [line.id, toListedLine(line, units)]),
  );
  const kept = new Map<string, KeptNode>();
  const lines: ListedLine[] = [];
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
  const units = unitIndexIn(store);
  const same = previous?.listId === listId && previous.units === units;
  const held = same ? previous.kept : undefined;
  const { lines, kept } =
    held && held.size > 0
      ? readChangedLines(store, listId, bought, held, units)
      : readEveryLine(store, listId, bought, units);
  const unchanged =
    same &&
    previous.lines.length === lines.length &&
    previous.lines.every((node, index) => node === lines[index]);
  return unchanged ? previous : { listId, lines, kept, units };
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
  items: ListedLine[],
  loaded: boolean,
): ConnectionData<ListedLine> => ({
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
  const stalled = useFeedStalled();
  const toBuy = useTableRead(
    store,
    LINE_TABLES,
    `lines:${listId ?? ''}:0`,
    (open, previous) =>
      listId ? readTab(open, listId, false, previous) : NO_TAB,
    NO_TAB,
  ).lines;
  const bought = useTableRead(
    store,
    LINE_TABLES,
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
      loading: !!listId && !held && (!store || (!offline && !stalled)),
      error:
        !!listId && !!store && !held && offline ? NOT_HELD_OFFLINE : undefined,
      isTransitioning: false,
    },
    actions: {
      // A held list catches up through the feed, never a read of its own.
      refetch: async () => {
        feedEngine.retry();
      },
    },
  };
}
