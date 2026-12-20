import { feedOnReplicaOnly, type RowFeedSpec } from '#apollo/feed/rowFeed';
import { heldIn } from '#replica/heldRows';
import { CATEGORY_ROW_TABLES } from '#entities/category/categoryRows.generated';
import { CURRENCY_ROW_TABLES } from '#entities/currency/currencyRows.generated';
import { OFFLINE_LIMITS_ROW_TABLES } from '#entities/offlineLimits/offlineLimitsRows.generated';
import { STORE_CHAIN_ROW_TABLES } from '#entities/storeChain/storeChainRows.generated';
import { UNIT_ROW_TABLES } from '#entities/unit/unitRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import {
  ReferenceFeedChangesDocument,
  ReferenceFeedSnapshotDocument,
} from './referenceFeed.generated';

// The scope's root first, then each entity it holds.
export const REFERENCE_TABLES = [
  ...OFFLINE_LIMITS_ROW_TABLES,
  ...UNIT_ROW_TABLES,
  ...CURRENCY_ROW_TABLES,
  ...CATEGORY_ROW_TABLES,
  ...STORE_CHAIN_ROW_TABLES,
];

/**
 * The reference data every account shares, over the replica: one scope whose
 * root is the offline limits, then every unit, currency, category and chain.
 */
const REFERENCE_ROWS: RowFeedSpec = {
  kind: SyncScopeKind.Reference,
  tables: REFERENCE_TABLES,
  changes: ReferenceFeedChangesDocument,
  snapshot: ReferenceFeedSnapshotDocument,
  rowsOf: store => heldIn(store, REFERENCE_TABLES),
  // Every held row's units, categories and chains resolve from it.
  isOnScreen: () => true,
  // The same for every account, so only a device's first sign-in reads it.
  keptAcrossSessions: true,
};

/** The reference feed, which only the replica holds. */
export const referenceFeedOnStore = feedOnReplicaOnly(REFERENCE_ROWS);
