import { feedOnReplicaOnly, type RowFeedSpec } from '#apollo/feed/rowFeed';
import { heldIn, heldUnder } from '#replica/heldRows';
import { ACCOUNT_ROW_TABLES } from '#entities/account/accountRows.generated';
import { SAVED_RECIPE_ROW_TABLES } from '#entities/recipe/savedRecipeRows.generated';
import { DISMISSAL_ROW_TABLES } from '#entities/dismissedSuggestion/dismissalRows.generated';
import { DISLIKED_FOOD_ROW_TABLES } from '#entities/dislikedFood/dislikedFoodRows.generated';
import {
  STORE_ROW_TABLES,
  STORE_TABLE,
  USUAL_STORE_TABLE,
} from '#entities/store/storeRows.generated';
import { notificationsArrived } from '#entities/account/notificationArrivals';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import {
  UserFeedChangesDocument,
  UserFeedSnapshotDocument,
} from './userFeed.generated';

/** The tables only the account's scope fills: the account, its saves and votes, its dismissals and dislikes. */
const ACCOUNT_ONLY_TABLES = [
  ...ACCOUNT_ROW_TABLES,
  ...SAVED_RECIPE_ROW_TABLES,
  ...DISMISSAL_ROW_TABLES,
  ...DISLIKED_FOOD_ROW_TABLES,
];

/**
 * The account over the replica: the device holds one, so the tables only it
 * fills are its scope, with the stores and usual stores the person owns,
 * whose tables each home's scope shares.
 */
const ACCOUNT_ROWS: RowFeedSpec = {
  kind: SyncScopeKind.User,
  tables: [...ACCOUNT_ONLY_TABLES, ...STORE_ROW_TABLES],
  changes: UserFeedChangesDocument,
  snapshot: UserFeedSnapshotDocument,
  rowsOf: (store, userId) => [
    ...heldIn(store, ACCOUNT_ONLY_TABLES),
    ...heldUnder(store, STORE_TABLE.name, 'ownerUserId', [userId]),
    ...heldUnder(store, USUAL_STORE_TABLE.name, 'ownerUserId', [userId]),
  ],
  // Settings shape every screen's amounts, so the account is read first.
  isOnScreen: () => true,
  arrived: notificationsArrived,
};

/** The account feed, which only the replica holds. */
export const userFeedOnStore = feedOnReplicaOnly(ACCOUNT_ROWS);
