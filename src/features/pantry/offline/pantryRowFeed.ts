import { feedOnReplicaOnly, type RowFeedSpec } from '#apollo/feed/rowFeed';
import { heldUnder } from '#replica/heldRows';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  PANTRY_ROW_TABLES,
  PANTRY_TABLE,
} from '#entities/pantryItem/pantryRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { selectedPantryId } from '#store/accessors';
import type { RowStore } from '#replica/rowStore';
import type { RowKey } from '#replica/rowWrites';
import {
  PantryReplicaChangesDocument,
  PantryReplicaSnapshotDocument,
} from './pantryReplica.generated';

/** A stack's own row and the batches under it. */
export const rowsOfStack = (store: RowStore, stackId: string): RowKey[] => [
  { table: PANTRY_ITEM_TABLE.name, id: stackId },
  ...heldUnder(store, PANTRY_ITEM_BATCH_TABLE.name, 'pantryItemId', [stackId]),
];

/** A pantry's own row, its stacks, and the batches under them. */
export function rowsOfPantry(store: RowStore, pantryId: string): RowKey[] {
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
  isOnScreen: id => selectedPantryId() === id,
};

/** The pantry feed, which only the replica holds. */
export const pantryFeedOnStore = feedOnReplicaOnly(PANTRY_ROWS);
