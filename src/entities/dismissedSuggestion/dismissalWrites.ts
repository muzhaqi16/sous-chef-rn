/** The dismissal write its data module sends, and the rows it changes. */
import type { OperationVariables } from '@apollo/client';
import { defineRowWrite } from '#apollo/pendingWrites/defineRowWrite';
import { UpdateSuggestionDismissalDocument } from '#operations/item/item.generated';
import type { RowMutator } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import {
  DISMISSED_SUGGESTION_TABLE,
  type DismissedSuggestionFields,
} from './dismissalRows.generated';

export type SuggestionDismissalInputs = {
  /** The dismissal's row, under the id the server computes for it. */
  dismissal: DismissedSuggestionFields;
};

const dismissedOf = ({ input }: OperationVariables): boolean | undefined => {
  const value: unknown = input;
  return isRecord(value) && typeof value.isDismissed === 'boolean'
    ? value.isDismissed
    : undefined;
};

/**
 * A dismissal is its row, and an Undo takes the row away. The answer states
 * neither, so the row it settles is the one the write put or took.
 */
const dismissalRows: RowMutator<SuggestionDismissalInputs> = {
  apply: (edit, { variables, inputs: { dismissal } }) => {
    if (!dismissedOf(variables)) {
      edit.remove(DISMISSED_SUGGESTION_TABLE, dismissal.id);
    } else if (!edit.read(DISMISSED_SUGGESTION_TABLE, dismissal.id)) {
      edit.put(DISMISSED_SUGGESTION_TABLE, dismissal);
    }
  },
  commit: (_read, { variables, inputs: { dismissal } }) =>
    dismissedOf(variables)
      ? [{ table: DISMISSED_SUGGESTION_TABLE.name, row: { ...dismissal } }]
      : [],
  removes: ({ variables, inputs: { dismissal } }) =>
    dismissedOf(variables) === false
      ? [{ table: DISMISSED_SUGGESTION_TABLE.name, id: dismissal.id }]
      : [],
};

const itemIdOf = ({ input }: OperationVariables): string | undefined => {
  const value: unknown = input;
  return isRecord(value) && typeof value.itemId === 'string'
    ? value.itemId
    : undefined;
};

/** An Undo follows the dismissal it takes back. */
export const updateSuggestionDismissalWrite = defineRowWrite(
  UpdateSuggestionDismissalDocument,
  {
    orderedBy: ({ variables }) => {
      const itemId = itemIdOf(variables);
      return itemId ? `suggestion:${itemId}` : undefined;
    },
    rows: dismissalRows,
  },
);
