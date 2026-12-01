import {
  feedOnReplica,
  heldUnder,
  type RowFeedSpec,
} from '#apollo/feed/rowFeed';
import { dropHome } from '#domain/dropHome';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_ROW_TABLES,
  HOME_TABLE,
  STORAGE_LOCATION_TABLE,
} from '#entities/home/homeRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import type { RowStore } from '#replica/rowStore';
import { useStore } from '#store';
import { listInHeldPantries } from '../cache/feedRows';
import { addToHomesCache } from '../hooks/homeCacheUpdaters';
import { homeFeedAdapter } from './homeFeed';
import { importHeldHomes } from './homeImport';
import {
  HomeReplicaChangesDocument,
  HomeReplicaSnapshotDocument,
} from './homeReplica.generated';

const locationIdsOf = (store: RowStore, homeId: string): Set<string> =>
  new Set(
    heldUnder(store, STORAGE_LOCATION_TABLE.name, 'homeId', [homeId]).map(
      ({ id }) => id,
    ),
  );

/**
 * The homes over the replica. Until their readers move, Apollo's cache still
 * lists the person's homes and a held pantry's locations, so a home read in
 * full joins the list, an evicted one leaves it, and a new location joins its
 * home's held pantries.
 */
const HOME_ROWS: RowFeedSpec = {
  kind: SyncScopeKind.Home,
  tables: HOME_ROW_TABLES,
  changes: HomeReplicaChangesDocument,
  snapshot: HomeReplicaSnapshotDocument,
  rowsOf: (store, id) => [
    { table: HOME_TABLE.name, id },
    ...heldUnder(store, HOME_MEMBERSHIP_TABLE.name, 'homeId', [id]),
    ...heldUnder(store, STORAGE_LOCATION_TABLE.name, 'homeId', [id]),
  ],
  isOnScreen: id => useStore.getState().selectedHomeId === id,
  applyPage: ({ cache, store, scopeId, changed }, land) => {
    const held = locationIdsOf(store, scopeId);
    land();
    listInHeldPantries(
      cache,
      scopeId,
      changed
        .filter(({ table }) => table === STORAGE_LOCATION_TABLE.name)
        .map(({ row }) => row.id)
        .filter(id => !held.has(id)),
    );
  },
  importHeld: rows => importHeldHomes(rows, SyncScopeKind.Home),
  replaced: (cache, id) =>
    addToHomesCache(cache, { __typename: 'Home', id }, { position: 'end' }),
  evicted: dropHome,
};

/** The home feed: the replica's while it is open, Apollo's cache's otherwise. */
export const homeFeedOnStore = feedOnReplica(HOME_ROWS, homeFeedAdapter);
