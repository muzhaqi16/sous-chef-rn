/** The pantry item writes its data module sends, and the rows each changes. */
import { defineRowWrite } from '#apollo/pendingWrites/defineRowWrite';
import {
  entityFieldsMutator,
  type EntityFieldsInputs,
} from '#replica/entityFieldsMutator';
import {
  PANTRY_ITEM_BATCH_TABLE,
  type PantryItemBatchRow,
} from './pantryRows.generated';
import { OpenPantryItemBatchDocument } from './pantryItemWrites.generated';

type OpenBatchInputs = EntityFieldsInputs<PantryItemBatchRow> & {
  /** The batch's stack, whose version rises with its batch's. */
  pantryItemId: string;
};

export const openPantryItemBatchWrite = defineRowWrite(
  OpenPantryItemBatchDocument,
  {
    subject: { key: 'batchId' },
    // It moves its stack, so it stays behind that stack's writes.
    orderedBy: ({ inputs }: { inputs: OpenBatchInputs }) => inputs.pantryItemId,
    rows: entityFieldsMutator([PANTRY_ITEM_BATCH_TABLE]),
  },
);
