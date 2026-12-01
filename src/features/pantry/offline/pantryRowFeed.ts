import {
  feedOnReplica,
  heldUnder,
  type RowFeedSpec,
} from '#apollo/feed/rowFeed';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  PANTRY_ROW_TABLES,
  PANTRY_TABLE,
} from '#entities/pantryItem/pantryRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import type { RowStore } from '#replica/rowStore';
import type { RowKey } from '#replica/rowWrites';
import { pantryFeedAdapter } from './pantryFeed';
import { importHeldPantries } from './pantryImport';
import {
  PantryReplicaChangesDocument,
  PantryReplicaSnapshotDocument,
} from './pantryReplica.generated';

/** A pantry's own row, its stacks, and the batches under them. */
function rowsOfPantry(store: RowStore, pantryId: string): RowKey[] {
  const stacks = heldUnder(store, PANTRY_ITEM_TABLE.name, 'pantryId', [
    pantryId,
  ]);
  return [
    { table: PANTRY_TABLE.name, id: pantryId },
    ...stacks,
    ...heldUnder(
      store,
      PANTRY_ITEM_BATCH_TABLE.name,
      'pantryItemId',
      stacks.map(({ id }) => id),
    ),
  ];
}

/** The pantries over the replica. */
const PANTRY_ROWS: RowFeedSpec = {
  kind: SyncScopeKind.Pantry,
  tables: PANTRY_ROW_TABLES,
  changes: PantryReplicaChangesDocument,
  snapshot: PantryReplicaSnapshotDocument,
  rowsOf: rowsOfPantry,
  isOnScreen: id => pantryFeedAdapter.isOnScreen(id),
  importHeld: rows => importHeldPantries(rows, SyncScopeKind.Pantry),
};

/** The pantry feed: the replica's while it is open, Apollo's cache's otherwise. */
export const pantryFeedOnStore = feedOnReplica(PANTRY_ROWS, pantryFeedAdapter);
