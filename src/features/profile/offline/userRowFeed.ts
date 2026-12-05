import {
  feedOnReplicaOnly,
  heldIn,
  type RowFeedSpec,
} from '#apollo/feed/rowFeed';
import { ACCOUNT_ROW_TABLES } from '#entities/user/accountRows.generated';
import { DISMISSAL_ROW_TABLES } from '#entities/dismissedSuggestion/dismissalRows.generated';
import { notificationsArrived } from '#entities/user/notificationArrivals';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import {
  UserFeedChangesDocument,
  UserFeedSnapshotDocument,
} from './userFeed.generated';

/** Every table the account's scope fills: the account and its dismissals. */
const USER_ROW_TABLES = [...ACCOUNT_ROW_TABLES, ...DISMISSAL_ROW_TABLES];

/** The account over the replica: the device holds one, so its tables are its scope. */
const ACCOUNT_ROWS: RowFeedSpec = {
  kind: SyncScopeKind.User,
  tables: USER_ROW_TABLES,
  changes: UserFeedChangesDocument,
  snapshot: UserFeedSnapshotDocument,
  rowsOf: store => heldIn(store, USER_ROW_TABLES),
  // Settings shape every screen's amounts, so the account is read first.
  isOnScreen: () => true,
  arrived: notificationsArrived,
};

/** The account feed, which only the replica holds. */
export const userFeedOnStore = feedOnReplicaOnly(ACCOUNT_ROWS);
