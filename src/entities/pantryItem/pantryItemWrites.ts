/** The pantry item writes its data module sends, and the rows each changes. */
import { defineRowWrite } from '#apollo/pendingWrites/defineRowWrite';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import { PANTRY_ROW_TABLES } from './pantryRows.generated';
import { OpenPantryItemBatchDocument } from './pantryItemWrites.generated';

export const openPantryItemBatchWrite = defineRowWrite(
  OpenPantryItemBatchDocument,
  {
    subject: { key: 'batchId' },
    rows: entityFieldsMutator(PANTRY_ROW_TABLES),
  },
);
