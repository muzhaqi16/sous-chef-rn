/** What each shopping-list write takes, and how a stale line edit settles. */
import type { OperationVariables } from '@apollo/client';
import type { RowFields } from '#apollo/pendingWrites/conflictRead';
import type { ConflictRead } from '#apollo/pendingWrites/types';
import { isRecord } from '#utils/isRecord';
import { ShoppingListItemForConflictDocument } from './shoppingListItemConflict.generated';
import type { LocalPantryItem } from '#entities/pantryItem/writeLocalPantryItem';
import type { LocalShoppingListItem } from './items';

export type AddRowsInputs = {
  listId: string;
  rows: LocalShoppingListItem[];
  now: string;
};

export type UpdateRowInputs = {
  /** What the row shows meanwhile, in its own field names. */
  fields?: Readonly<Record<string, unknown>>;
  purchase?: { listId: string; isPurchased: boolean; now: string };
  /** The row as the person saw it. */
  baseline?: RowFields;
};

export type RemoveRowsInputs = { listId: string };

export const listLineConflict: ConflictRead<UpdateRowInputs> = {
  typename: 'ShoppingListItem',
  query: ShoppingListItemForConflictDocument,
  changed: ({ fields, purchase }) => ({
    ...fields,
    ...(purchase && { purchaseInfo: { isPurchased: purchase.isPurchased } }),
  }),
};

export type CreateListInputs = {
  list: {
    id: string;
    name: string;
    isDefault?: boolean | null;
    homeId?: string | null;
  };
  /** No auth identity means no ownership row, so the list waits for its answer. */
  owner: {
    id: string;
    email?: string | null;
    displayName?: string | null;
  } | null;
  /** The lines the create carries. */
  rows: LocalShoppingListItem[];
  now: string;
};

export type MoveToPantryInputs = {
  row: LocalPantryItem;
  /** The list on screen; the line stays as it is without one. */
  listId?: string;
  now: string;
};

/** The line a move names, the stack it makes, and whether the line leaves the list. */
export function movedLineOf(variables: OperationVariables) {
  const input: unknown = variables.input;
  if (!isRecord(input)) return null;
  const { pantryItemId, id, removeFromList } = input;
  return typeof pantryItemId === 'string' && typeof id === 'string'
    ? { pantryItemId, lineId: id, removeFromList }
    : null;
}
