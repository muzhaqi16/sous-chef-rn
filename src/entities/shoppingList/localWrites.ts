/** What each shopping-list write takes, and how a stale line edit settles. */
import type { OperationVariables } from '@apollo/client';
import type { RowFields } from '#apollo/pendingWrites/conflictRead';
import type { ConflictRead } from '#apollo/pendingWrites/types';
import type { CurrencyAmountInput } from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';
import { ShoppingListItemForConflictDocument } from './shoppingListItemConflict.generated';
import type { LocalPantryItem } from '#entities/pantryItem/writeLocalPantryItem';
import type { LocalShoppingListItem } from './items';
import type { RowFieldEdits } from '#replica/entityFieldsMutator';
import type { ShoppingListItemRow } from './listRows.generated';

export type AddRowsInputs = {
  listId: string;
  rows: LocalShoppingListItem[];
  now: string;
};

export type UpdateRowInputs = {
  /** What the row shows meanwhile, in its own field names. */
  fields?: RowFieldEdits<ShoppingListItemRow>;
  purchase?: {
    listId: string;
    isPurchased: boolean;
    now: string;
    /** What was bought and what one of it cost, where the purchase states them. */
    paid?: Partial<
      Pick<
        ShoppingListItemRow['purchaseInfo'],
        'purchasedQuantity' | 'unitPrice'
      >
    >;
    /** Where it is bought; unstated for a purchase at no known store. */
    store?: ShoppingListItemRow['purchaseInfo']['store'];
    /** Who buys it. */
    by?: ShoppingListItemRow['purchaseInfo']['purchasedBy'];
  };
  /** The row as the person saw it. */
  baseline?: RowFields;
  /**
   * Its pieces stand for the line's unit, which the server names when it
   * answers the line's add: a replay states the unit the line names by then.
   */
  inLineUnit?: true;
};

export type RemoveRowsInputs = { listId: string };

/** Where bought lines were bought after all. */
export type CorrectStoreInputs = {
  store: NonNullable<ShoppingListItemRow['purchaseInfo']['store']>;
};

/**
 * A line's fields as its conflict read states them: an amount by its figure
 * and unit, as the readings are the server's to derive.
 */
export const comparedLineFields = (fields: RowFields): RowFields =>
  isRecord(fields.quantity)
    ? {
        ...fields,
        quantity: { value: fields.quantity.value, unit: fields.quantity.unit },
      }
    : fields;

export const listLineConflict: ConflictRead<UpdateRowInputs> = {
  typename: 'ShoppingListItem',
  query: ShoppingListItemForConflictDocument,
  changed: ({ fields = {}, purchase }) => ({
    ...comparedLineFields(fields),
    ...(purchase && { purchaseInfo: { isPurchased: purchase.isPurchased } }),
  }),
};

export type CreateListInputs = {
  list: {
    id: string;
    name: string;
    isDefault?: boolean | null;
    homeId?: string | null;
    description?: string | null;
    tags?: readonly string[] | null;
    budgetAmount?: CurrencyAmountInput | null;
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
  /** Kept with the package the move makes. */
  notes?: string | null;
  now: string;
};

/** The line a move names, the stack it makes, and whether the line leaves the list. */
export function movedLineOf(variables: OperationVariables) {
  const input: unknown = variables.input;
  if (!isRecord(input)) return null;
  const { pantryItemId, id, shouldRemoveFromList } = input;
  return typeof pantryItemId === 'string' && typeof id === 'string'
    ? { pantryItemId, lineId: id, shouldRemoveFromList }
    : null;
}
