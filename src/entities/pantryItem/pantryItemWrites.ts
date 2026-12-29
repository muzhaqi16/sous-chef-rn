/** The pantry item writes its data module sends, and the rows each changes. */
import { defineRowWrite } from '#apollo/pendingWrites/defineRowWrite';
import type { OperationVariables } from '@apollo/client';
import type { EntityFieldsInputs } from '#replica/entityFieldsMutator';
import type { RowMutator } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import { openBatch } from './packageRows';
import type { PantryItemBatchRow } from './pantryRows.generated';
import { OpenPantryItemBatchDocument } from './pantryItemWrites.generated';

type OpenBatchInputs = EntityFieldsInputs<PantryItemBatchRow> & {
  /** The batch's stack, whose version rises with its batch's. */
  pantryItemId: string;
};

const textIn = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

/** What a write that opens or uses a package says of it: the day, and the id its sealed ones take. */
export const openedAsStated = ({ input }: OperationVariables) => {
  const stated: Record<string, unknown> = isRecord(input) ? input : {};
  return {
    today: textIn(stated.today),
    sealedId: textIn(stated.sealedBatchId),
  };
};

/** How much of it the person said they opened; null where they were not asked. */
const amountOpened = ({ input }: OperationVariables): number | null =>
  isRecord(input) &&
  isRecord(input.quantity) &&
  typeof input.quantity.value === 'number'
    ? input.quantity.value
    : null;

const openBatchRows: RowMutator<OpenBatchInputs> = {
  apply: (edit, { variables, inputs: { entity, fields } }) => {
    const openedAt = textIn(fields.openedAt);
    if (!entity || !openedAt) return;
    openBatch(
      edit,
      entity.id,
      { ...openedAsStated(variables), opened: amountOpened(variables) },
      openedAt,
    );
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
