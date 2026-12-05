import { asc, eq } from 'drizzle-orm';
import {
  PANTRY_ITEM_BATCH_TABLE,
  pantryItemBatchRows,
} from '#entities/pantryItem/pantryRows.generated';
import {
  PantryItemBatchFragmentDoc,
  type PantryItemBatchFragment,
} from '#entities/pantryItem/batches.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { useTableRead } from '#replica/useLiveRows';
import { definitionOf, picked } from '#replica/useRowFragment';

const NO_BATCHES: PantryItemBatchFragment[] = [];

/** A stack's batches as the replica holds them, each in its own fragment's shape. */
export function useRowBatches(pantryItemId: string | null) {
  const store = heldReplica();
  return useTableRead(
    pantryItemId ? store : null,
    PANTRY_ITEM_BATCH_TABLE.name,
    `batches:${pantryItemId ?? ''}`,
    open => {
      const definition = definitionOf(
        PantryItemBatchFragmentDoc,
        'PantryItemBatchFragment',
      );
      if (!pantryItemId || !definition) return NO_BATCHES;
      return rowDb(open)
        .select()
        .from(pantryItemBatchRows)
        .where(eq(pantryItemBatchRows.pantryItemId, pantryItemId))
        .orderBy(asc(pantryItemBatchRows.id))
        .all()
        .map(
          row =>
            // Picked by the fragment's own selection, so it is the fragment's shape.
            picked(definition.selectionSet, {
              ...row,
              __typename: 'PantryItemBatch',
            }) as PantryItemBatchFragment,
        );
    },
    NO_BATCHES,
  );
}
