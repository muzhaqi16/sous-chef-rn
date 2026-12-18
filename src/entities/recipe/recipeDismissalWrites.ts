/** The recipe dismissal write, and the row it changes. */
import type { OperationVariables } from '@apollo/client';
import { defineRowWrite } from '#apollo/pendingWrites/defineRowWrite';
import type { RowMutator } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import { UpdateRecipeDismissalDocument } from './recipeDismissal.generated';
import {
  DISMISSED_RECIPE_TABLE,
  type DismissedRecipeFields,
} from './savedRecipeRows.generated';

export type RecipeDismissalInputs = {
  /** The dismissal's row, under the id the server computes for it. */
  dismissal: DismissedRecipeFields;
};

const inputOf = ({ input }: OperationVariables) => {
  const value: unknown = input;
  return isRecord(value) ? value : {};
};

const dismissedOf = (variables: OperationVariables): boolean | undefined => {
  const { isDismissed } = inputOf(variables);
  return typeof isDismissed === 'boolean' ? isDismissed : undefined;
};

/**
 * A dismissal is its row, and an Undo takes the row away. The answer states
 * neither, so the row it settles is the one the write put or took.
 */
const dismissalRows: RowMutator<RecipeDismissalInputs> = {
  apply: (edit, { variables, inputs: { dismissal } }) => {
    if (!dismissedOf(variables)) {
      edit.remove(DISMISSED_RECIPE_TABLE, dismissal.id);
    } else if (!edit.read(DISMISSED_RECIPE_TABLE, dismissal.id)) {
      edit.put(DISMISSED_RECIPE_TABLE, dismissal);
    }
  },
  commit: (_read, { variables, inputs: { dismissal } }) =>
    dismissedOf(variables)
      ? [{ table: DISMISSED_RECIPE_TABLE.name, row: { ...dismissal } }]
      : [],
  removes: ({ variables, inputs: { dismissal } }) =>
    dismissedOf(variables) === false
      ? [{ table: DISMISSED_RECIPE_TABLE.name, id: dismissal.id }]
      : [],
};

/** An Undo follows the dismissal it takes back. */
export const updateRecipeDismissalWrite = defineRowWrite(
  UpdateRecipeDismissalDocument,
  {
    orderedBy: ({ variables }) => {
      const { recipeId } = inputOf(variables);
      return typeof recipeId === 'string'
        ? `recipe-dismissal:${recipeId}`
        : undefined;
    },
    rows: dismissalRows,
  },
);
