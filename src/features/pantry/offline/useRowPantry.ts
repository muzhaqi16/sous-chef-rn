import { STORAGE_LOCATION_TABLE } from '#entities/home/homeRows.generated';
import { readHeldLocations } from '#entities/storageLocation/heldLocations';
import type { StorageLocation } from '#entities/storageLocation/domain/storageLocation';
import {
  isDueBy,
  pantryCountsOf,
  type CountedStack,
} from '#entities/pantryItem/pantryCounts';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import type { PantryDetails } from '#entities/pantryItem/domain/pantry';
import { readPantryItemsIn } from '#entities/pantryItem/pantryItemData';
import {
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  pantryItemRows,
  pantryRows,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import type { PantryItemFilters } from '#features/pantry/domain/pantryItemFilters';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { reachOf } from '#replica/localReplica';
import { heldReplica } from '#replica/heldReplica';
import { REACH_TABLE, type RowStore } from '#replica/rowStore';
import { rowDb } from '#replica/rowDb';
import { useTableRead } from '#replica/useLiveRows';
import {
  heldReadLoading,
  readFeedAgain,
  useFeedStalled,
} from '#hooks/data/feedState';

/** One pantry as the device holds it, with its stacks and its home's locations. */
export type PantryRead = PantryDetails & {
  stats: ReturnType<typeof pantryCountsOf>;
  items: PantryItem[];
  storageLocations: StorageLocation[];
};

/** A horizon past any stock's date, as `SoonestDatedItem` asks with. */
const WHOLE_HORIZON_DAYS = 3650;

// A position's kind is the feed's string.
const PANTRY_KIND: string = SyncScopeKind.Pantry;

const counted = (row: PantryItemRow): CountedStack => ({
  quantity: row.quantity.value,
  heldQuantity: row.heldQuantity.value,
  minQuantity: row.minQuantity?.value ?? null,
  expiresOn: row.expiresOn,
  expiryKind: row.expiryKind,
  storageState: row.storageState,
  storageLocationId: row.storageLocation?.id ?? null,
});

/** Every word of `search`, any order, ignoring case and punctuation, in the name or notes. */
function matchesSearch(stack: PantryItem, search: string): boolean {
  const words = (text: string) =>
    text
      .toLocaleLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  const held = new Set([
    ...words(stack.name),
    ...words(stack.storageNotes ?? ''),
  ]);
  const heldText = [...held].join(' ');
  return words(search).every(word => heldText.includes(word));
}

/** The filters as the API applies them, on the stacks held. */
function filtered(
  stacks: readonly PantryItem[],
  filters: PantryItemFilters | null | undefined,
  today: string,
): PantryItem[] {
  if (!filters) return [...stacks];
  const { search, tags } = filters;
  return stacks.filter(
    stack =>
      (!filters.storageLocationId ||
        stack.storageLocationId === filters.storageLocationId) &&
      (!filters.storageState || stack.storageState === filters.storageState) &&
      (!filters.itemId || stack.itemId === filters.itemId) &&
      (!filters.condition || stack.condition === filters.condition) &&
      (!filters.lowStock || stack.isLowStock) &&
      // Expiring here has no lower bound: the expired come with it.
      (!filters.expiringSoon ||
        isDueBy(
          stack,
          filters.today ?? today,
          filters.expirationDays ?? undefined,
        )) &&
      (!tags?.length || tags.every(tag => stack.tags.includes(tag))) &&
      (!search || matchesSearch(stack, search)),
  );
}

/** The order the API answers in: the newest added first, ties by id. */
const newestAddedFirst = (stacks: PantryItem[]): PantryItem[] =>
  stacks.sort((a, b) =>
    a.createdAt === b.createdAt
      ? a.id.localeCompare(b.id)
      : a.createdAt < b.createdAt
      ? 1
      : -1,
  );

/**
 * One pantry from the replica: its stacks as the filters ask, its
 * counts derived by the API's rules over every stack held, and its home's
 * locations. Undefined while its row is not held.
 */
function readPantry(
  store: RowStore,
  pantryId: string,
  filters: PantryItemFilters | null | undefined,
  today: string,
): PantryRead | undefined {
  const pantry = rowDb(store)
    .select()
    .from(pantryRows)
    .where(eq(pantryRows.id, pantryId))
    .get();
  if (!pantry) return undefined;
  const stacks = readPantryItemsIn(store, pantryId);
  const storageLocations = readHeldLocations(store, pantry.homeId);
  return {
    id: pantry.id,
    homeId: pantry.homeId,
    name: pantry.name,
    isDefault: pantry.isDefault,
    description: pantry.description,
    stats: pantryCountsOf(stacks, today, storageLocations),
    items: newestAddedFirst(filtered(stacks, filters, today)),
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
  today,
  offline,
}: {
  pantryId: string | null;
  filters: PantryItemFilters | null | undefined;
  today: string;
  offline: boolean;
}) {
  const store = heldReplica();
  const stalled = useFeedStalled();
  const data = useTableRead(
    store,
    [PANTRY_TABLE.name, PANTRY_ITEM_TABLE.name, STORAGE_LOCATION_TABLE.name],
    `pantry:${JSON.stringify([pantryId, filters, today])}`,
    open => (pantryId ? readPantry(open, pantryId, filters, today) : undefined),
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
    loading:
      !!pantryId &&
      heldReadLoading({ held: !!data, notFound, offline, stalled }),
    refetch: readFeedAgain,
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
  return pantryCountsOf(readPantryItemsIn(store, pantryId), today, []);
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
  const stalled = useFeedStalled();
  const counts = useTableRead(
    pantryId ? store : null,
    [PANTRY_TABLE.name, PANTRY_ITEM_TABLE.name],
    `pantry-counts:${pantryId ?? ''}:${today}`,
    open => (pantryId ? readPantryCounts(open, pantryId, today) : undefined),
    undefined,
  );
  return {
    counts,
    loading:
      !!pantryId && heldReadLoading({ held: !!counts, offline, stalled }),
  };
}

/** A pantry's storage locations, read once from the replica with no watcher. */
export function heldPantryLocations(pantryId: string): StorageLocation[] {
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
 * The name the pantry lists its dated stock that expires first by, from the
 * replica, by the expiring rule over a horizon wide enough to take every date.
 * Null with nothing dated held.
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
      return soonest?.itemName ?? null;
    },
    null,
  );
}
