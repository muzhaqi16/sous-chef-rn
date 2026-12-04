/**
 * What the queue reads of each shopping-list write: its inputs, its subject
 * and how a stale one settles. The replica's mutators show the change.
 */
import type { OperationVariables } from '@apollo/client';
import type { RowFields } from '#apollo/pendingWrites/conflictRead';
import { replicaOnly } from '#apollo/pendingWrites/bindLocalWrite';
import type { ConflictRead, LocalWrite } from '#apollo/pendingWrites/types';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { isRecord } from '#utils/isRecord';
import {
  ShoppingListItemConflict_ShoppingListItemFragmentDoc,
  ShoppingListItemForConflictDocument,
} from './shoppingListItemConflict.generated';
import {
  listAnsweredPantryItem,
  showLocalPantryItem,
} from '#entities/pantryItem/items';
import type { LocalPantryItem } from '#entities/pantryItem/writeLocalPantryItem';
import type { LocalShoppingListItem } from './items';

export type AddRowsInputs = {
  listId: string;
  rows: LocalShoppingListItem[];
  now: string;
};

export const addRows = replicaOnly<AddRowsInputs>();

export type UpdateRowInputs = {
  /** What the row shows meanwhile, in its own field names. */
  fields?: Readonly<Record<string, unknown>>;
  purchase?: { listId: string; isPurchased: boolean; now: string };
  /** The row as the person saw it. */
  baseline?: RowFields;
};

export type RemoveRowsInputs = { listId: string };

const rowConflict: ConflictRead<UpdateRowInputs> = {
  typename: 'ShoppingListItem',
  query: ShoppingListItemForConflictDocument,
  fragment: ShoppingListItemConflict_ShoppingListItemFragmentDoc,
  changed: ({ fields, purchase }) => ({
    ...fields,
    ...(purchase && { purchaseInfo: { isPurchased: purchase.isPurchased } }),
  }),
};

export const updateRow = replicaOnly<UpdateRowInputs>({
  keyed: true,
  // A pull confirming the row has put it where the server has it.
  settlesFromFeed: true,
  conflict: rowConflict,
});

export const removeRows = replicaOnly<RemoveRowsInputs>();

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

export const createList = replicaOnly<CreateListInputs>();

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

/**
 * A move to the pantry. The replica shows both scopes; where it did not open,
 * only the stack it makes shows, in Apollo's pantry.
 */
export const moveToPantry: LocalWrite<MoveToPantryInputs> = {
  apply(cache, { variables, inputs: { row, now } }) {
    const moved = movedLineOf(variables);
    if (!moved) return;
    showLocalPantryItem(
      cache,
      { __typename: 'PantryItem', id: moved.pantryItemId },
      row,
      now,
    );
  },
  commit(cache, { variables, inputs: { row } }, data) {
    const moved = movedLineOf(variables);
    if (!moved) return;
    const payload: unknown = appliedPayload(data);
    listAnsweredPantryItem(cache, row.pantryId, moved.pantryItemId, payload);
  },
};

export const removeList = replicaOnly();
