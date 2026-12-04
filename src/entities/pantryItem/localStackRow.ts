import type { ReferenceReader } from '#apollo/pendingWrites/localEffects';
import type { RowRead } from '#replica/rowWrites';
import { heldStorageLocation } from '#entities/storageLocation/localStorageLocation';
import type { PantryItemFields } from './pantryRows.generated';
import { readingOf } from './stockRows';
import {
  knownLocalPantryItem,
  type LocalPantryItem,
} from './writeLocalPantryItem';
import { WriteLocalPantryItem_RowFragmentDoc } from './writeLocalPantryItem.generated';

/**
 * A stack a write makes, as the replica's row, complete until the server
 * answers: what the write knows, else what the online tier holds, else the
 * schema's neutral, as `writeLocalPantryItem` writes it to Apollo's cache.
 */
export function completeLocalStack(
  read: RowRead,
  reference: ReferenceReader,
  id: string,
  row: LocalPantryItem,
  now: string,
): PantryItemFields {
  const { neutral, neutralByType, quantity, unitId, known } =
    knownLocalPantryItem(id, row, now);
  const { usageRecordsConnection: _usage, ...stack } = reference.complete({
    fragment: WriteLocalPantryItem_RowFragmentDoc,
    fragmentName: 'writeLocalPantryItem_row',
    neutral,
    neutralByType,
    known,
  });
  // A picked location is a home row, which only the replica holds.
  const location = row.storageLocationId
    ? heldStorageLocation(read, row.storageLocationId)
    : null;
  return {
    ...stack,
    amountLeft: readingOf(stack.unit, quantity, unitId),
    ...(location && { storageLocation: location }),
  };
}
