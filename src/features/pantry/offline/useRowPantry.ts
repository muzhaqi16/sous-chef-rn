import { feedEngine } from '#apollo/feed/feedEngine';
import { STORAGE_LOCATION_TABLE } from '#entities/home/homeRows.generated';
import {
  readHeldLocations,
  type HeldLocation,
} from '#entities/storageLocation/heldLocations';
import {
  isDueBy,
  pantryCountsOf,
  type CountedStack,
} from '#entities/pantryItem/pantryCounts';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import {
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  pantryItemRows,
  pantryRows,
  type PantryItemRow,
  type PantryRow,
} from '#entities/pantryItem/pantryRows.generated';
import {
  PantryItemOrderField,
  SortOrder,
  SyncScopeKind,
  type PantryItemFilters,
  type PantryItemOrder,
} from '#graphql/generated/schemaTypes';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { REACH_TABLE, reachOf } from '#replica/localReplica';
import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { rowDb } from '#replica/rowDb';
import { useTableRead } from '#replica/useLiveRows';

/** One pantry as the device holds it, with its stacks and its home's locations. */
export type PantryRead = PantryRow & {
  stats: ReturnType<typeof pantryCountsOf>;
  items: PantryItemRow[];
  storageLocations: HeldLocation[];
};

/** A horizon past any stock's date, as `SoonestDatedItem` asks with. */
const WHOLE_HORIZON_DAYS = 3650;

// A position's kind is the feed's string.
const PANTRY_KIND: string = SyncScopeKind.Pantry;

const counted = (row: PantryItemRow): CountedStack => ({
  quantity: row.quantity,
  heldQuantity: row.heldQuantity,
  minQuantity: row.minQuantity,
  expiresOn: row.expiresOn,
  expiryKind: row.expiryKind,
  storageState: row.storageState,
  storageLocationId: row.storageLocation?.id ?? null,
});

/** Every word of `search`, any order, ignoring case and punctuation, in the name or notes. */
function matchesSearch(row: PantryItemRow, search: string): boolean {
  const words = (text: string) =>
    text
      .toLocaleLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  const held = new Set([
    ...words(row.itemName),
    ...words(row.storageNotes ?? ''),
  ]);
  const heldText = [...held].join(' ');
  return words(search).every(word => heldText.includes(word));
}

/** The filters as the API applies them, on the stacks held. */
function filtered(
  rows: readonly PantryItemRow[],
  filters: PantryItemFilters | null | undefined,
  today: string,
): PantryItemRow[] {
  if (!filters) return [...rows];
  const { search, tags } = filters;
  return rows.filter(
    row =>
      (!filters.storageLocationId ||
        row.storageLocation?.id === filters.storageLocationId) &&
      (!filters.storageState || row.storageState === filters.storageState) &&
      (!filters.itemId || row.itemId === filters.itemId) &&
      (!filters.condition || row.condition === filters.condition) &&
      (!filters.lowStock || row.isLowStock) &&
      // Expiring here has no lower bound: the expired come with it.
      (!filters.expiringSoon ||
        isDueBy(
          counted(row),
          filters.today ?? today,
          filters.expirationDays ?? undefined,
        )) &&
      (!tags?.length || tags.every(tag => row.tags.includes(tag))) &&
      (!search || matchesSearch(row, search)),
  );
}

type Comparable = string | number | null;

function orderValueOf(
  field: PantryItemOrderField,
): (row: PantryItemRow) => Comparable {
  switch (field) {
    case PantryItemOrderField.AddedAt:
    case PantryItemOrderField.CreatedAt:
      return row => row.createdAt;
    case PantryItemOrderField.CurrentQuantity:
      return row => row.heldQuantity;
    case PantryItemOrderField.ExpiresOn:
      return row => row.expiresOn;
    case PantryItemOrderField.ItemName:
      return row => row.itemName.toLocaleLowerCase();
  }
}

const NEWEST_ADDED: PantryItemOrder[] = [
  { field: PantryItemOrderField.AddedAt, direction: SortOrder.Desc },
];

/**
 * The order the API answers in: each key asked for in turn, else the newest
 * added first, and ties by id.
 */
function ordered(
  rows: PantryItemRow[],
  orderBy: PantryItemOrder[] | null | undefined,
): PantryItemRow[] {
  const keys = (orderBy?.length ? orderBy : NEWEST_ADDED).map(
    ({ field, direction }) => ({
      valueOf: orderValueOf(field),
      sign: direction === SortOrder.Asc ? 1 : -1,
    }),
  );
  return rows.sort((a, b) => {
    for (const { valueOf, sign } of keys) {
      const [x, y] = [valueOf(a), valueOf(b)];
      if (x === y) continue;
      // A stack with no value goes last either way, as the API sorts nulls.
      if (x === null) return 1;
      if (y === null) return -1;
      return x < y ? -sign : sign;
    }
    return a.id.localeCompare(b.id);
  });
}

const stacksOf = (store: RowStore, pantryId: string): PantryItemRow[] =>
  rowDb(store)
    .select()
    .from(pantryItemRows)
    .where(eq(pantryItemRows.pantryId, pantryId))
    .all();

/**
 * One pantry from the replica: its stacks as the filters and order ask, its
 * counts derived by the API's rules over every stack held, and its home's
 * locations. Undefined while its row is not held.
 */
function readPantry(
  store: RowStore,
  pantryId: string,
  filters: PantryItemFilters | null | undefined,
  orderBy: PantryItemOrder[] | null | undefined,
  today: string,
): PantryRead | undefined {
  const pantry = rowDb(store)
    .select()
    .from(pantryRows)
    .where(eq(pantryRows.id, pantryId))
    .get();
  if (!pantry) return undefined;
  const stacks = stacksOf(store, pantryId);
  const storageLocations = readHeldLocations(store, pantry.homeId);
  return {
    ...pantry,
    stats: pantryCountsOf(stacks.map(counted), today, storageLocations),
    items: ordered(filtered(stacks, filters, today), orderBy),
    storageLocations,
  };
}

/**
 * A pantry from the replica. A pantry it does not hold is not found (`null`)
 * once the reach is read and leaves it out, and no create of it waits to be
 * sent; before that it is loading while the server can be reached.
 */
export function useRowPantry({
  pantryId,
  filters,
  orderBy,
  today,
  offline,
}: {
  pantryId: string | null;
  filters: PantryItemFilters | null | undefined;
  orderBy: PantryItemOrder[] | null | undefined;
  today: string;
  offline: boolean;
}) {
  const store = heldReplica();
  const data = useTableRead(
    store,
    [PANTRY_TABLE.name, PANTRY_ITEM_TABLE.name, STORAGE_LOCATION_TABLE.name],
    `pantry:${JSON.stringify([pantryId, filters, orderBy, today])}`,
    open =>
      pantryId
        ? readPantry(open, pantryId, filters, orderBy, today)
        : undefined,
    undefined,
  );
  const reach = useTableRead(
    store,
    REACH_TABLE,
    'pantry-reach',
    open => reachOf(open, PANTRY_KIND),
    null,
  );
  const notFound =
    !!pantryId &&
    !data &&
    reach !== null &&
    !reach.has(pantryId) &&
    !queueStore.holdsCreateFor(pantryId);
  return {
    data: notFound ? null : data,
    loading: !!pantryId && !data && !notFound && !offline,
    refetch: async () => {
      feedEngine.catchUp();
    },
  };
}

/** A pantry's counts alone, from every stack the replica holds of it. */
function readPantryCounts(store: RowStore, pantryId: string, today: string) {
  const held = rowDb(store)
    .select({ id: pantryRows.id })
    .from(pantryRows)
    .where(eq(pantryRows.id, pantryId))
    .get();
  if (!held) return undefined;
  return pantryCountsOf(stacksOf(store, pantryId).map(counted), today, []);
}

/**
 * A pantry's counts from the replica, by the API's rules; undefined while it
 * holds no such pantry, loading then while the server can be reached.
 */
export function useRowPantryCounts(
  pantryId: string | null,
  today: string,
  offline: boolean,
) {
  const store = heldReplica();
  const counts = useTableRead(
    pantryId ? store : null,
    [PANTRY_TABLE.name, PANTRY_ITEM_TABLE.name],
    `pantry-counts:${pantryId ?? ''}:${today}`,
    open => (pantryId ? readPantryCounts(open, pantryId, today) : undefined),
    undefined,
  );
  return { counts, loading: !!pantryId && !counts && !offline };
}

/** A pantry's storage locations, read once from the replica with no watcher. */
export function heldPantryLocations(pantryId: string): HeldLocation[] {
  const store = heldReplica();
  if (!store) return [];
  const held = rowDb(store)
    .select({ homeId: pantryRows.homeId })
    .from(pantryRows)
    .where(eq(pantryRows.id, pantryId))
    .get();
  return held ? readHeldLocations(store, held.homeId) : [];
}

/**
 * The name of a pantry's dated stock that expires first, from the replica:
 * what `SoonestDatedItem` asks the server for, by the same expiring rule over
 * a horizon wide enough to take every date. Null with nothing dated held.
 */
export function useRowSoonestDated(
  pantryId: string | null,
  today: string,
): string | null {
  const store = heldReplica();
  return useTableRead(
    pantryId ? store : null,
    PANTRY_ITEM_TABLE.name,
    `soonest-dated:${pantryId ?? ''}:${today}`,
    open => {
      const [soonest] = rowDb(open)
        .select()
        .from(pantryItemRows)
        .where(
          and(
            eq(pantryItemRows.pantryId, pantryId ?? ''),
            isNotNull(pantryItemRows.expiresOn),
          ),
        )
        .orderBy(asc(pantryItemRows.expiresOn), asc(pantryItemRows.id))
        .all()
        .filter(row => isDueBy(counted(row), today, WHOLE_HORIZON_DAYS));
      return soonest?.item.name ?? null;
    },
    null,
  );
}
