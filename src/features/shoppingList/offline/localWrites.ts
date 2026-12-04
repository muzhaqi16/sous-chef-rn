import { completeLocalStack } from '#entities/pantryItem/localStackRow';
import {
  PANTRY_ITEM_TABLE,
  type PantryItemFields,
} from '#entities/pantryItem/pantryRows.generated';
import type { OperationVariables } from '@apollo/client';
import { eq } from 'drizzle-orm';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import {
  asQueued,
  withCurrentUnits,
} from '#apollo/offlineQueue/replayPreparation';
import { adoptAnsweredStack } from '#entities/pantryItem/answeredStack';
import type { RowEdit, RowMutator, RowRead } from '#replica/rowWrites';
import {
  reconcileShoppingAddReplay,
  reconcileShoppingCreateReplay,
} from './replayReconcilers';
import { ListStatus, StoreDepartment } from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';
import type { LocalShoppingListItem } from '#entities/shoppingList/items';
import type {
  AddRowsInputs,
  CreateListInputs,
  MoveToPantryInputs,
  RemoveRowsInputs,
  UpdateRowInputs,
} from '#entities/shoppingList/localWrites';
import {
  listLineConflict,
  movedLineOf,
} from '#entities/shoppingList/localWrites';
import {
  AddItemToShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  CancelRecurringDocument,
  CompleteShoppingListDocument,
  CreateRecurringShoppingListDocument,
  CreateShoppingListDocument,
  DeleteShoppingListDocument,
  DeleteShoppingListReminderDocument,
  MarkShoppingListAsTemplateDocument,
  MarkShoppingListAsActiveDocument,
  MarkShoppingListAsDefaultDocument,
  MoveShoppingItemToPantryDocument,
  RemoveItemFromShoppingListDocument,
  UpdateShoppingListDocument,
  UpdateShoppingListItemDocument,
  UpdateShoppingListReminderDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  SHOPPING_LIST_COLLABORATOR_TABLE,
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  shoppingListCollaboratorRows,
  shoppingListItemRows,
  type ShoppingListFields,
  type ShoppingListItemFields,
} from '#entities/shoppingList/listRows.generated';
import {
  markLineBought,
  moveListCounts,
} from '#entities/shoppingList/listRowEdits';
import { Items_RowFragmentDoc } from '#entities/shoppingList/items.generated';
import { List_RowFragmentDoc } from '#entities/shoppingList/list.generated';
import {
  NEUTRAL_LOCAL_SHOPPING_LIST_ITEM,
  NEUTRAL_LOCAL_SHOPPING_LIST_ITEM_BY_TYPE,
} from '#entities/shoppingList/shoppingListItemRowNeutral.generated';
import {
  NEUTRAL_LOCAL_SHOPPING_LIST,
  NEUTRAL_LOCAL_SHOPPING_LIST_BY_TYPE,
} from '#entities/shoppingList/shoppingListRowNeutral.generated';
import type { ReferenceReader } from '#replica/pendingWrite';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';

// What each write changes in the replica's rows. Answers land as rows, so
// none has a `commit`.

/** New lines and lists, complete in the row's shape, taken as the write is made. */
type CompletedLines = { lines?: readonly ShoppingListItemFields[] };
type CompletedList = CompletedLines & { listRow?: ShoppingListFields };

/**
 * A line a create adds, complete until the server answers: what the create
 * knows, else what the online tier holds (its catalog item and unit), else the
 * schema's neutral. It is shelved where its item is (the API's rule).
 */
function completeLine(
  reference: ReferenceReader,
  listId: string,
  line: LocalShoppingListItem,
  now: string,
): ShoppingListItemFields {
  const completed = reference.complete({
    fragment: Items_RowFragmentDoc,
    fragmentName: 'items_row',
    neutral: NEUTRAL_LOCAL_SHOPPING_LIST_ITEM,
    neutralByType: NEUTRAL_LOCAL_SHOPPING_LIST_ITEM_BY_TYPE,
    known: {
      __typename: 'ShoppingListItem',
      id: line.id,
      // The server owns the version; its answer carries the real one.
      version: 1,
      createdAt: now,
      updatedAt: now,
      shoppingList: { __typename: 'ShoppingList', id: listId },
      itemName: line.itemName,
      quantity: line.quantity ?? 1,
      quantityInput: line.quantityInput ?? null,
      unitName: line.unitName ?? null,
      category: line.category ?? null,
      notes: null,
      sortOrder: line.sortOrder ?? '',
      storeDepartmentOverride: null,
      purchaseInfo: {
        __typename: 'ShoppingListItemPurchaseInfo',
        isPurchased: false,
        movedToPantryAt: null,
      },
      item: line.itemId ? { __typename: 'Item', id: line.itemId } : null,
      unit: line.unitId ? { __typename: 'Unit', id: line.unitId } : null,
    },
  });
  return {
    ...completed,
    storeDepartment: completed.item?.storeDepartment ?? StoreDepartment.Other,
  };
}

const completeLines = (
  reference: ReferenceReader,
  listId: string | undefined,
  { rows = [], now }: Partial<Pick<AddRowsInputs, 'rows' | 'now'>>,
): ShoppingListItemFields[] =>
  listId && now
    ? rows.map(line => completeLine(reference, listId, line, now))
    : [];

/** A list a create makes, complete the same way, its owner's profile included. */
function completeList(
  reference: ReferenceReader,
  { list, owner, now }: Partial<CreateListInputs>,
): ShoppingListFields | undefined {
  // With no identity there is no ownership row: the list waits for its answer.
  if (!list || !owner || !now) return undefined;
  const homeId = list.homeId ?? null;
  return reference.complete({
    fragment: List_RowFragmentDoc,
    fragmentName: 'list_row',
    neutral: NEUTRAL_LOCAL_SHOPPING_LIST,
    neutralByType: NEUTRAL_LOCAL_SHOPPING_LIST_BY_TYPE,
    known: {
      __typename: 'ShoppingList',
      id: list.id,
      version: 1,
      updatedAt: now,
      name: list.name,
      isDefault: list.isDefault ?? false,
      homeId,
      home: homeId ? { __typename: 'Home', id: homeId } : null,
      status: ListStatus.Active,
      isRecurring: false,
      isPublic: false,
      canMoveToPantry: true,
      totalItems: 0,
      completedItems: 0,
      remainingItems: 0,
      completionRate: 0,
      ownerships: [
        {
          __typename: 'ShoppingListOwnership',
          id: `${list.id}:${owner.id}`,
          userId: owner.id,
          user: {
            __typename: 'User',
            id: owner.id,
            email: owner.email ?? null,
            displayName: owner.displayName ?? null,
          },
        },
      ],
    },
  });
}

function addLines(
  edit: RowEdit,
  listId: string,
  lines: readonly ShoppingListItemFields[],
): void {
  const added = lines.filter(
    line => !edit.read(SHOPPING_LIST_ITEM_TABLE, line.id),
  );
  added.forEach(line => edit.put(SHOPPING_LIST_ITEM_TABLE, line));
  moveListCounts(edit, listId, added.length, 0);
}

const inputOf = (variables: OperationVariables): Record<string, unknown> =>
  isRecord(variables.input) ? variables.input : {};

/** The lines a removal names: one `id`, or a batch's `ids`. */
function removedIds(variables: OperationVariables): string[] {
  const { id, ids } = inputOf(variables);
  if (typeof id === 'string') return [id];
  return Array.isArray(ids)
    ? ids.filter((entry: unknown) => typeof entry === 'string')
    : [];
}

const addRowsMutator: RowMutator<AddRowsInputs & CompletedLines> = {
  captures: ['lines'],
  capture: (_read, _variables, { given, reference }) => ({
    lines: completeLines(reference, given.listId, given),
  }),
  apply: (edit, { inputs: { listId, lines = [] } }) =>
    addLines(edit, listId, lines),
};

const updateRowMutator: RowMutator<UpdateRowInputs> = {
  // What the person saw: a stale edit is compared with it (`conflictOutcome`).
  capture: (read, variables) => {
    const { id } = inputOf(variables);
    const line =
      typeof id === 'string' ? read.read(SHOPPING_LIST_ITEM_TABLE, id) : null;
    if (!line) return {};
    const { purchaseInfo, unit, netWeightUnit, ...fields } = line;
    return {
      baseline: {
        ...fields,
        unit,
        netWeightUnit,
        purchaseInfo: { isPurchased: purchaseInfo.isPurchased },
      },
    };
  },
  apply: (edit, { variables, inputs: { fields, purchase } }) => {
    const { id } = inputOf(variables);
    if (typeof id !== 'string') return;
    const line = edit.read(SHOPPING_LIST_ITEM_TABLE, id);
    if (!line) return;
    if (fields) edit.patch(SHOPPING_LIST_ITEM_TABLE, id, fields);
    if (purchase && purchase.isPurchased !== line.isPurchased) {
      edit.patch(SHOPPING_LIST_ITEM_TABLE, id, {
        // A flip clears the move to pantry, as `resolveStamp` does.
        purchaseInfo: {
          ...line.purchaseInfo,
          isPurchased: purchase.isPurchased,
          movedToPantryAt: null,
        },
        updatedAt: purchase.now,
      });
      moveListCounts(edit, line.listId, 0, purchase.isPurchased ? 1 : -1);
    }
  },
};

const removeRowsMutator: RowMutator<RemoveRowsInputs> = {
  removes: ({ variables }) =>
    removedIds(variables).map(id => ({
      table: SHOPPING_LIST_ITEM_TABLE.name,
      id,
    })),
  apply: (edit, { variables, inputs: { listId } }) => {
    const lines = removedIds(variables).flatMap(id => {
      const line = edit.read(SHOPPING_LIST_ITEM_TABLE, id);
      return line ? [line] : [];
    });
    lines.forEach(line => edit.remove(SHOPPING_LIST_ITEM_TABLE, line.id));
    moveListCounts(
      edit,
      listId,
      -lines.length,
      -lines.filter(line => line.isPurchased).length,
    );
  },
};

const createListMutator: RowMutator<CreateListInputs & CompletedList> = {
  captures: ['listRow', 'lines'],
  capture: (_read, _variables, { given, reference }) => ({
    listRow: completeList(reference, given),
    lines: completeLines(reference, given.list?.id, given),
  }),
  apply: (edit, { inputs: { list, listRow, lines = [] } }) => {
    if (!listRow) return;
    if (!edit.read(SHOPPING_LIST_TABLE, list.id)) {
      edit.put(SHOPPING_LIST_TABLE, listRow);
    }
    addLines(edit, list.id, lines);
  },
};

type DeleteListInputs = {
  lineIds?: readonly string[];
  collaboratorIds?: readonly string[];
};

const rowsOfList = (read: RowRead, listId: string) => ({
  lineIds: read
    .select(shoppingListItemRows, eq(shoppingListItemRows.listId, listId))
    .map(line => line.id),
  collaboratorIds: read
    .select(
      shoppingListCollaboratorRows,
      eq(shoppingListCollaboratorRows.listId, listId),
    )
    .map(collaborator => collaborator.id),
});

/** A list goes with its lines and collaborators; its answer names only the list. */
const deleteListMutator: RowMutator<DeleteListInputs> = {
  captures: ['lineIds', 'collaboratorIds'],
  capture: (read, variables) => {
    const { id } = inputOf(variables);
    return typeof id === 'string' ? rowsOfList(read, id) : {};
  },
  apply: (edit, { variables }) => {
    const { id } = inputOf(variables);
    if (typeof id !== 'string') return;
    const { lineIds, collaboratorIds } = rowsOfList(edit, id);
    lineIds.forEach(lineId => edit.remove(SHOPPING_LIST_ITEM_TABLE, lineId));
    collaboratorIds.forEach(collaboratorId =>
      edit.remove(SHOPPING_LIST_COLLABORATOR_TABLE, collaboratorId),
    );
    edit.remove(SHOPPING_LIST_TABLE, id);
  },
  removes: ({ variables, inputs: { lineIds = [], collaboratorIds = [] } }) => {
    const { id } = inputOf(variables);
    if (typeof id !== 'string') return [];
    return [
      { table: SHOPPING_LIST_TABLE.name, id },
      ...lineIds.map(lineId => ({
        table: SHOPPING_LIST_ITEM_TABLE.name,
        id: lineId,
      })),
      ...collaboratorIds.map(collaboratorId => ({
        table: SHOPPING_LIST_COLLABORATOR_TABLE.name,
        id: collaboratorId,
      })),
    ];
  },
};

/** Fields on one list row: settings, completion, template, recurrence, reminders. */
const listFieldsMutator = entityFieldsMutator([SHOPPING_LIST_TABLE]);

/** What each local-first list write changes in the row store. */
type CompletedMove = { stackRow?: PantryItemFields };

/**
 * A move to the pantry, one write over two scopes: the stack it makes, and
 * the line, which leaves the list or stays on it bought and stamped, as the
 * server does. One write, so a refusal restores both and a replay moves once.
 */
const moveToPantryMutator: RowMutator<MoveToPantryInputs & CompletedMove> = {
  captures: ['stackRow'],
  capture: (read, variables, { given: { row, now }, reference }) => {
    const moved = movedLineOf(variables);
    return moved && row && now
      ? {
          stackRow: completeLocalStack(
            read,
            reference,
            moved.pantryItemId,
            row,
            now,
          ),
        }
      : {};
  },
  apply: (edit, { variables, inputs: { stackRow, now } }) => {
    const moved = movedLineOf(variables);
    if (!moved) return;
    if (stackRow && !edit.read(PANTRY_ITEM_TABLE, stackRow.id)) {
      edit.put(PANTRY_ITEM_TABLE, stackRow);
    }
    const line = edit.read(SHOPPING_LIST_ITEM_TABLE, moved.lineId);
    if (!line) return;
    if (moved.removeFromList) {
      edit.remove(SHOPPING_LIST_ITEM_TABLE, line.id);
      moveListCounts(edit, line.listId, -1, line.isPurchased ? -1 : 0);
      return;
    }
    markLineBought(edit, line.id, now, { movedToPantry: true });
  },
  removes: ({ variables }) => {
    const moved = movedLineOf(variables);
    return moved?.removeFromList
      ? [{ table: SHOPPING_LIST_ITEM_TABLE.name, id: moved.lineId }]
      : [];
  },
};

// Each document this feature sends as a local write: its rows, and how its
// replay is restated and settled.
export const addItemToShoppingListWrite = defineRowWrite(
  AddItemToShoppingListDocument,
  {
    subject: { key: 'items', mints: true },
    rows: addRowsMutator,
    prepare: withCurrentUnits,
    mergeReporter: reconcileShoppingAddReplay,
  },
);
export const createShoppingListWrite = defineRowWrite(
  CreateShoppingListDocument,
  { rows: createListMutator, mergeReporter: reconcileShoppingCreateReplay },
);
export const deleteShoppingListWrite = defineRowWrite(
  DeleteShoppingListDocument,
  { rows: deleteListMutator },
);
export const updateShoppingListItemWrite = defineRowWrite(
  UpdateShoppingListItemDocument,
  {
    keyed: true,
    // A pull confirming the row has put it where the server has it.
    settlesFromFeed: true,
    conflict: listLineConflict,
    rows: updateRowMutator,
    prepare: withCurrentUnits,
    overwritesQuantity: 'whenSet',
  },
);
export const removeItemFromShoppingListWrite = defineRowWrite(
  RemoveItemFromShoppingListDocument,
  { subject: { deletes: true }, rows: removeRowsMutator, prepare: asQueued },
);
export const bulkRemoveItemsFromShoppingListWrite = defineRowWrite(
  BulkRemoveItemsFromShoppingListDocument,
  { subject: { key: 'ids', deletes: true }, rows: removeRowsMutator },
);
export const updateShoppingListWrite = defineRowWrite(
  UpdateShoppingListDocument,
  { rows: listFieldsMutator },
);
export const completeShoppingListWrite = defineRowWrite(
  CompleteShoppingListDocument,
  { rows: listFieldsMutator },
);
export const markShoppingListAsActiveWrite = defineRowWrite(
  MarkShoppingListAsActiveDocument,
  { rows: listFieldsMutator },
);
export const markShoppingListAsDefaultWrite = defineRowWrite(
  MarkShoppingListAsDefaultDocument,
  { rows: listFieldsMutator },
);
export const markShoppingListAsTemplateWrite = defineRowWrite(
  MarkShoppingListAsTemplateDocument,
  { rows: listFieldsMutator },
);
export const createRecurringShoppingListWrite = defineRowWrite(
  CreateRecurringShoppingListDocument,
  { rows: listFieldsMutator },
);
export const cancelRecurringWrite = defineRowWrite(CancelRecurringDocument, {
  rows: listFieldsMutator,
});
export const updateShoppingListReminderWrite = defineRowWrite(
  UpdateShoppingListReminderDocument,
  { rows: listFieldsMutator },
);
export const deleteShoppingListReminderWrite = defineRowWrite(
  DeleteShoppingListReminderDocument,
  { rows: listFieldsMutator },
);
export const moveShoppingItemToPantryWrite = defineRowWrite(
  MoveShoppingItemToPantryDocument,
  {
    subject: { key: 'pantryItemId', mints: true },
    rows: moveToPantryMutator,
    // `pantryItemId` is a HINT, honoured only when the move creates a stack:
    // a pantry that already stocks the item restocks that stack, by its id.
    mergeReporter: adoptAnsweredStack('pantryItemId'),
  },
);

/** The shopping list writes, for the kernel's list. */
export const LIST_ROW_WRITES: readonly RegisteredRowWrite[] = [
  addItemToShoppingListWrite,
  createShoppingListWrite,
  deleteShoppingListWrite,
  updateShoppingListItemWrite,
  removeItemFromShoppingListWrite,
  bulkRemoveItemsFromShoppingListWrite,
  updateShoppingListWrite,
  completeShoppingListWrite,
  markShoppingListAsActiveWrite,
  markShoppingListAsDefaultWrite,
  markShoppingListAsTemplateWrite,
  createRecurringShoppingListWrite,
  cancelRecurringWrite,
  updateShoppingListReminderWrite,
  deleteShoppingListReminderWrite,
  moveShoppingItemToPantryWrite,
];
