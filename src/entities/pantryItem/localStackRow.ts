import type { ReferenceReader } from '#apollo/pendingWrites/localEffects';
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
  return { ...stack, amountLeft: readingOf(stack.unit, quantity, unitId) };
}
