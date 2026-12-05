import { asc, eq } from 'drizzle-orm';
import {
  PANTRY_ITEM_BATCH_TABLE,
  pantryItemBatchRows,
  type PantryItemBatchRow,
} from '#entities/pantryItem/pantryRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { useTableRead } from '#replica/useLiveRows';

const NO_BATCHES: PantryItemBatchRow[] = [];

/** A stack's batches as the replica holds them. */
export function useRowBatches(pantryItemId: string | null) {
  const store = heldReplica();
  return useTableRead(
    pantryItemId ? store : null,
    PANTRY_ITEM_BATCH_TABLE.name,
    `batches:${pantryItemId ?? ''}`,
    open =>
      pantryItemId
        ? rowDb(open)
            .select()
            .from(pantryItemBatchRows)
            .where(eq(pantryItemBatchRows.pantryItemId, pantryItemId))
            .orderBy(asc(pantryItemBatchRows.id))
            .all()
        : NO_BATCHES,
    NO_BATCHES,
  );
}
