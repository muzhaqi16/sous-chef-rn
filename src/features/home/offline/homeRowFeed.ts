import { feedOnReplicaOnly, type RowFeedSpec } from '#apollo/feed/rowFeed';
import { heldUnder } from '#replica/heldRows';
import { dropHome } from '#domain/dropHome';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_ROW_TABLES,
  HOME_TABLE,
  STORAGE_LOCATION_TABLE,
} from '#entities/home/homeRows.generated';
import {
  STORE_ROW_TABLES,
  STORE_TABLE,
  USUAL_STORE_TABLE,
} from '#entities/store/storeRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import {
  HomeReplicaChangesDocument,
  HomeReplicaSnapshotDocument,
} from './homeReplica.generated';

/** The homes over the replica, with the stores and usual stores each owns. */
const HOME_ROWS: RowFeedSpec = {
  kind: SyncScopeKind.Home,
  tables: [...HOME_ROW_TABLES, ...STORE_ROW_TABLES],
  changes: HomeReplicaChangesDocument,
  snapshot: HomeReplicaSnapshotDocument,
  rowsOf: (store, id) => [
    { table: HOME_TABLE.name, id },
    ...heldUnder(store, HOME_MEMBERSHIP_TABLE.name, 'homeId', [id]),
    ...heldUnder(store, STORAGE_LOCATION_TABLE.name, 'homeId', [id]),
    ...heldUnder(store, STORE_TABLE.name, 'ownerHomeId', [id]),
    ...heldUnder(store, USUAL_STORE_TABLE.name, 'ownerHomeId', [id]),
  ],
  isOnScreen: id => useStore.getState().selectedHomeId === id,
  evicted: dropHome,
};

/** The home feed, which only the replica holds. */
export const homeFeedOnStore = feedOnReplicaOnly(HOME_ROWS);
