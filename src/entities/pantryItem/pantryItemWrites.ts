/** The pantry item writes its data module sends, and the rows each changes. */
import { defineRowWrite } from '#apollo/pendingWrites/defineRowWrite';
import type { OperationVariables } from '@apollo/client';
import { dateOnceOpened } from '#domain/expiry';
import {
  entityFieldsMutator,
  type EntityFieldsInputs,
} from '#replica/entityFieldsMutator';
import type { RowMutator } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import { isInFreezer } from './domain/pantryItem';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  type PantryItemBatchRow,
} from './pantryRows.generated';
import { OpenPantryItemBatchDocument } from './pantryItemWrites.generated';
import { storageOf } from './stockRows';

type OpenBatchInputs = EntityFieldsInputs<PantryItemBatchRow> & {
  /** The batch's stack, whose version rises with its batch's. */
  pantryItemId: string;
};

const openedFields = entityFieldsMutator([PANTRY_ITEM_BATCH_TABLE]);

/** The day the person opened it, as the write states it. */
const openedOn = ({ input }: OperationVariables): string | null => {
  const stated: unknown = input;
  return isRecord(stated) && typeof stated.today === 'string'
    ? stated.today
    : null;
};

// Its item's opened life may end sooner than its date, and a stack reads the
// soonest of its packages. In the freezer only the server says what it has.
const openBatchRows: RowMutator<OpenBatchInputs> = {
  apply: (edit, write) => {
    openedFields.apply(edit, write);
    const { entity, pantryItemId } = write.inputs;
    const today = openedOn(write.variables);
    const batch = entity && edit.read(PANTRY_ITEM_BATCH_TABLE, entity.id);
    const stack = edit.read(PANTRY_ITEM_TABLE, pantryItemId);
    if (!batch || !stack) return;
    const dates =
      today === null || isInFreezer(storageOf(stack))
        ? null
        : dateOnceOpened(batch, stack.item.shelfLifeOpenedDays, today);
    if (dates) edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, dates);
    edit.patch(PANTRY_ITEM_TABLE, pantryItemId, {
      lastUsedAt: batch.openedAt,
      ...(dates &&
        (!stack.expiresOn || dates.expiresOn < stack.expiresOn) && {
          ...dates,
          earliestBatchExpiresOn: dates.expiresOn,
        }),
    });
  },
};

export const openPantryItemBatchWrite = defineRowWrite(
  OpenPantryItemBatchDocument,
  {
    subject: { key: 'batchId' },
    // It moves its stack, so it stays behind that stack's writes.
    orderedBy: ({ inputs }: { inputs: OpenBatchInputs }) => inputs.pantryItemId,
    rows: openBatchRows,
  },
);
