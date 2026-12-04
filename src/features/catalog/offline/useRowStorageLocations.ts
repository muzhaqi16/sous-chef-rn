import { feedEngine } from '#apollo/feed/feedEngine';
import {
  HOME_TABLE,
  STORAGE_LOCATION_TABLE,
} from '#entities/home/homeRows.generated';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import type { GetStorageLocationsQuery } from '#features/catalog/graphql/storageLocation.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { holdsKind, REACH_TABLE } from '#replica/localReplica';
import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { decodeRow } from '#replica/rowTables';
import { useTableRead } from '#replica/useLiveRows';

// A position's kind is the feed's string.
const HOME_KIND: string = SyncScopeKind.Home;

type LocationsHome = NonNullable<GetStorageLocationsQuery['home']>;
type LocationConnection = LocationsHome['storageLocationsConnection'];
type LocationEdge = LocationConnection['edges'][number];

/** A location with the count of the stacks held in it. */
export type HeldLocation = LocationEdge['node'] & { currentItemCount: number };

/** A home's locations, in the shape `GetStorageLocations` answers, with counts. */
export interface HeldLocations {
  __typename: 'Query';
  home:
    | (Omit<LocationsHome, 'storageLocationsConnection'> & {
        storageLocationsConnection: Omit<LocationConnection, 'edges'> & {
          edges: (Omit<LocationEdge, 'node'> & { node: HeldLocation })[];
        };
      })
    | null;
}

/**
 * A home's locations as `GetStorageLocations` answers them, from the replica:
 * a parent's name is its row's, and a location's item count is the stacks
 * held in it. A home whose row is not held is not found.
 */
function readLocations(store: RowStore, homeId: string): HeldLocations {
  const [heldHome] = store.read(
    `SELECT * FROM ${HOME_TABLE.name} WHERE id = ?`,
    [homeId],
  );
  if (!heldHome) return { __typename: 'Query', home: null };
  const home = decodeRow(HOME_TABLE, heldHome);
  const locations = store
    .read(
      `SELECT * FROM ${STORAGE_LOCATION_TABLE.name} WHERE homeId = ? ORDER BY sortOrder, name, id`,
      [homeId],
    )
    .map(row => decodeRow(STORAGE_LOCATION_TABLE, row));
  const names = new Map(locations.map(({ id, name }) => [id, name]));
  const counts = new Map(
    store
      .read(
        `SELECT storageLocationId AS id, COUNT(*) AS n FROM ${PANTRY_ITEM_TABLE.name} WHERE storageLocationId IN (SELECT id FROM ${STORAGE_LOCATION_TABLE.name} WHERE homeId = ?) GROUP BY storageLocationId`,
        [homeId],
      )
      .map(({ id, n }) => [String(id), Number(n)]),
  );
  return {
    __typename: 'Query',
    home: {
      __typename: 'Home',
      id: home.id,
      version: home.version,
      storageLocationsConnection: {
        __typename: 'StorageLocationConnection',
        totalCount: locations.length,
        edges: locations.map(location => {
          const parent = location.parentLocation;
          return {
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
              description: location.description,
              isClimateControlled: location.isClimateControlled,
              capacity: location.capacity,
              capacityUnit: location.capacityUnit,
              sortOrder: location.sortOrder,
              isDefault: location.isDefault,
              currentItemCount: counts.get(location.id) ?? 0,
              parentLocation: parent
                ? {
                    __typename: 'StorageLocation',
                    version: parent.version,
                    id: parent.id,
                    name: names.get(parent.id) ?? '',
                  }
                : null,
            },
          };
        }),
        pageInfo: {
          __typename: 'PageInfo',
          hasNextPage: false,
          endCursor: null,
        },
      },
    },
  };
}

/**
 * A home's storage locations from the replica, once every home reached is
 * held; loading before that while the server can be reached.
 */
export function useRowStorageLocations(
  homeId: string | null,
  offline: boolean,
) {
  const store = heldReplica();
  const held = useTableRead(
    store,
    [HOME_TABLE.name, REACH_TABLE],
    'homes-held',
    open => holdsKind(open, HOME_KIND),
    false,
  );
  const data = useTableRead<HeldLocations | undefined>(
    homeId && held ? store : null,
    [HOME_TABLE.name, STORAGE_LOCATION_TABLE.name, PANTRY_ITEM_TABLE.name],
    `locations:${homeId ?? ''}`,
    open => (homeId ? readLocations(open, homeId) : undefined),
    undefined,
  );
  return {
    data,
    loading: !!homeId && !held && !offline,
    refetch: async () => {
      feedEngine.catchUp();
    },
  };
}
