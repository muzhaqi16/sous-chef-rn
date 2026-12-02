import { feedEngine } from '#apollo/feed/feedEngine';
import {
  HOME_TABLE,
  STORAGE_LOCATION_TABLE,
} from '#entities/home/homeRows.generated';
import {
  isDueBy,
  pantryCountsOf,
  type CountedStack,
} from '#entities/pantryItem/pantryCounts';
import {
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import type { GetPantryQuery } from '#features/pantry/graphql/pantry.generated';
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
import { decodeRow } from '#replica/rowTables';
import { useTableRead } from '#replica/useLiveRows';

type Pantry = NonNullable<GetPantryQuery['pantry']>;
type ItemNode = Pantry['itemsConnection']['edges'][number]['node'];

/** A horizon past any stock's date, as `SoonestDatedItem` asks with. */
const WHOLE_HORIZON_DAYS = 3650;

/** The answer for a pantry the person does not reach. */
const NOT_FOUND: GetPantryQuery = { __typename: 'Query', pantry: null };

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

const itemNodeOf = (row: PantryItemRow): ItemNode => ({
  __typename: 'PantryItem',
  version: row.version,
  id: row.id,
  itemName: row.itemName,
  itemId: row.itemId,
  quantity: row.quantity,
  heldQuantity: row.heldQuantity,
  displayAmount: row.displayAmount,
  expiresOn: row.expiresOn,
  expiryKind: row.expiryKind,
  storageState: row.storageState,
  isLowStock: row.isLowStock,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  storageLocation: row.storageLocation
    ? {
        __typename: 'StorageLocation',
        version: row.storageLocation.version,
        id: row.storageLocation.id,
      }
    : null,
  unit: row.unit,
});

/**
 * One pantry as `GetPantry` answers it, from the replica: its stacks as the
 * filters and order ask, its counts derived by the API's rules over every
 * stack held, and its home's locations, each counting the stacks held in it.
 * Undefined until its home's row is held.
 */
function readPantry(
  store: RowStore,
  pantryId: string,
  filters: PantryItemFilters | null | undefined,
  orderBy: PantryItemOrder[] | null | undefined,
  today: string,
): GetPantryQuery | undefined {
  const [held] = store.read(`SELECT * FROM ${PANTRY_TABLE.name} WHERE id = ?`, [
    pantryId,
  ]);
  if (!held) return undefined;
  const pantry = decodeRow(PANTRY_TABLE, held);
  const [heldHome] = store.read(
    `SELECT * FROM ${HOME_TABLE.name} WHERE id = ?`,
    [pantry.homeId],
  );
  if (!heldHome) return undefined;
  const home = decodeRow(HOME_TABLE, heldHome);
  const stacks = store
    .read(`SELECT * FROM ${PANTRY_ITEM_TABLE.name} WHERE pantryId = ?`, [
      pantryId,
    ])
    .map(row => decodeRow(PANTRY_ITEM_TABLE, row));
  const locations = store
    .read(
      `SELECT * FROM ${STORAGE_LOCATION_TABLE.name} WHERE homeId = ? ORDER BY sortOrder, name, id`,
      [pantry.homeId],
    )
    .map(row => decodeRow(STORAGE_LOCATION_TABLE, row));
  const names = new Map(locations.map(({ id, name }) => [id, name]));
  const homeWide = new Map(
    store
      .read(
        `SELECT storageLocationId AS id, COUNT(*) AS n FROM ${PANTRY_ITEM_TABLE.name} WHERE storageLocationId IS NOT NULL GROUP BY storageLocationId`,
      )
      .map(({ id, n }) => [String(id), Number(n)]),
  );
  const items = ordered(filtered(stacks, filters, today), orderBy);
  return {
    __typename: 'Query',
    pantry: {
      __typename: 'Pantry',
      id: pantry.id,
      homeId: pantry.homeId,
      name: pantry.name,
      description: pantry.description,
      isDefault: pantry.isDefault,
      version: pantry.version,
      stats: {
        __typename: 'PantryStats',
        ...countsShape(pantryCountsOf(stacks.map(counted), today, locations)),
      },
      itemsConnection: {
        __typename: 'PantryItemConnection',
        edges: items.map(row => ({
          __typename: 'PantryItemEdge',
          node: itemNodeOf(row),
          cursor: row.id,
        })),
        pageInfo: {
          __typename: 'PageInfo',
          hasNextPage: false,
          endCursor: null,
        },
        totalCount: items.length,
      },
      home: {
        __typename: 'Home',
        id: home.id,
        version: home.version,
        storageLocationsConnection: {
          __typename: 'StorageLocationConnection',
          edges: locations.map(location => ({
            __typename: 'StorageLocationEdge',
            cursor: location.id,
            node: {
              __typename: 'StorageLocation',
              version: location.version,
              id: location.id,
              name: location.name,
              type: location.type,
              color: location.color,
              temperature: location.temperature,
              isDefault: location.isDefault,
              currentItemCount: homeWide.get(location.id) ?? 0,
              parentLocation: location.parentLocation
                ? {
                    __typename: 'StorageLocation',
                    version: location.parentLocation.version,
                    id: location.parentLocation.id,
                    name: names.get(location.parentLocation.id) ?? '',
                  }
                : null,
            },
          })),
          pageInfo: {
            __typename: 'PageInfo',
            hasNextPage: false,
            endCursor: null,
          },
          totalCount: locations.length,
        },
      },
    },
  };
}

/** The counts in the shape `GetPantry`'s stats take. */
const countsShape = (
  counts: ReturnType<typeof pantryCountsOf>,
): Omit<Pantry['stats'], '__typename'> => ({
  totalItems: counts.totalItems,
  expiringCount: counts.expiringCount,
  expiredCount: counts.expiredCount,
  lowStockCount: counts.lowStockCount,
  storageStateCounts: {
    __typename: 'StorageStateCounts',
    ...counts.storageStateCounts,
  },
  storageLocationCounts: counts.storageLocationCounts.map(entry => ({
    __typename: 'StorageLocationCount',
    ...entry,
  })),
});

/**
 * A pantry from the replica, in the shape `GetPantry` answers. A pantry it
 * does not hold is not found once the reach is read and leaves it out (and no
 * create of it waits to be sent); before that it is loading while the server
 * can be reached.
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
    [
      PANTRY_TABLE.name,
      PANTRY_ITEM_TABLE.name,
      HOME_TABLE.name,
      STORAGE_LOCATION_TABLE.name,
    ],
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
    data: notFound ? NOT_FOUND : data,
    loading: !!pantryId && !data && !notFound && !offline,
    refetch: async () => {
      feedEngine.catchUp();
    },
  };
}

/** A pantry's counts alone, from every stack the replica holds of it. */
function readPantryCounts(store: RowStore, pantryId: string, today: string) {
  const [held] = store.read(
    `SELECT id FROM ${PANTRY_TABLE.name} WHERE id = ?`,
    [pantryId],
  );
  if (!held) return undefined;
  const stacks = store
    .read(`SELECT * FROM ${PANTRY_ITEM_TABLE.name} WHERE pantryId = ?`, [
      pantryId,
    ])
    .map(row => counted(decodeRow(PANTRY_ITEM_TABLE, row)));
  return pantryCountsOf(stacks, today, []);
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
export function rowPantryLocations(store: RowStore, pantryId: string) {
  return (
    readPantry(
      store,
      pantryId,
      null,
      null,
      '',
    )?.pantry?.home.storageLocationsConnection.edges.map(({ node }) => node) ??
    []
  );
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
      const [soonest] = open
        .read(
          `SELECT * FROM ${PANTRY_ITEM_TABLE.name} WHERE pantryId = ? AND expiresOn IS NOT NULL ORDER BY expiresOn, id`,
          [pantryId ?? ''],
        )
        .map(row => decodeRow(PANTRY_ITEM_TABLE, row))
        .filter(row => isDueBy(counted(row), today, WHOLE_HORIZON_DAYS));
      return soonest?.item.name ?? null;
    },
    null,
  );
}
