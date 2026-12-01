import { completeLocalStack } from '#entities/pantryItem/localStackRow';
import {
  PANTRY_ITEM_TABLE,
  type PantryItemFields,
} from '#entities/pantryItem/pantryRows.generated';
import type { OperationVariables } from '@apollo/client';
import { bindLocalWrite } from '#apollo/pendingWrites/bindLocalWrite';
import type {
  RowEdit,
  RowMutator,
  RowMutatorTable,
  RowRead,
} from '#replica/rowWrites';
import { operationNameOf } from '#apollo/utils/documentOperation';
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
import { entityFields } from '#apollo/pendingWrites/entityFields';
import {
  addRows,
  createList,
  movedLineOf,
  moveToPantry,
  removeList,
  removeRows,
  updateRow,
} from '#entities/shoppingList/localWrites';
import {
  AddItemToShoppingListDocument,
  CancelRecurringDocument,
  CompleteShoppingListDocument,
  CreateRecurringShoppingListDocument,
  CreateShoppingListDocument,
  DeleteShoppingListDocument,
  DeleteShoppingListReminderDocument,
  MarkAsTemplateDocument,
  MarkShoppingListActiveDocument,
  MarkShoppingListAsDefaultDocument,
  MoveShoppingItemToPantryDocument,
  RemoveItemFromShoppingListDocument,
  RemoveItemsFromShoppingListDocument,
  UpdateShoppingListDocument,
  UpdateShoppingListItemDocument,
  UpdateShoppingListReminderDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  SHOPPING_LIST_COLLABORATOR_TABLE,
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  type ShoppingListFields,
  type ShoppingListItemFields,
} from './listRows.generated';
import { completionRateOf } from '#entities/shoppingList/completionRate';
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
import type { ReferenceReader } from '#apollo/pendingWrites/localEffects';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';

// Each document this feature sends as a local write, bound to its write.
export const addItemToShoppingListWrite = bindLocalWrite(
  AddItemToShoppingListDocument,
  { ...addRows, subject: { key: 'items', mints: true } },
);
export const createShoppingListWrite = bindLocalWrite(
  CreateShoppingListDocument,
  createList,
);
export const deleteShoppingListWrite = bindLocalWrite(
  DeleteShoppingListDocument,
  removeList,
);
export const updateShoppingListItemWrite = bindLocalWrite(
  UpdateShoppingListItemDocument,
  updateRow,
);
export const removeItemFromShoppingListWrite = bindLocalWrite(
  RemoveItemFromShoppingListDocument,
  { ...removeRows, subject: { deletes: true } },
);
export const removeItemsFromShoppingListWrite = bindLocalWrite(
  RemoveItemsFromShoppingListDocument,
  { ...removeRows, subject: { key: 'ids', deletes: true } },
);
export const updateShoppingListWrite = bindLocalWrite(
  UpdateShoppingListDocument,
  entityFields,
);
export const completeShoppingListWrite = bindLocalWrite(
  CompleteShoppingListDocument,
  entityFields,
);
export const markShoppingListActiveWrite = bindLocalWrite(
  MarkShoppingListActiveDocument,
  entityFields,
);
export const markShoppingListAsDefaultWrite = bindLocalWrite(
  MarkShoppingListAsDefaultDocument,
  entityFields,
);
export const markAsTemplateWrite = bindLocalWrite(
  MarkAsTemplateDocument,
  entityFields,
);
export const createRecurringShoppingListWrite = bindLocalWrite(
  CreateRecurringShoppingListDocument,
  entityFields,
);
export const cancelRecurringWrite = bindLocalWrite(
  CancelRecurringDocument,
  entityFields,
);
export const updateShoppingListReminderWrite = bindLocalWrite(
  UpdateShoppingListReminderDocument,
  entityFields,
);
export const deleteShoppingListReminderWrite = bindLocalWrite(
  DeleteShoppingListReminderDocument,
  entityFields,
);
export const moveShoppingItemToPantryWrite = bindLocalWrite(
  MoveShoppingItemToPantryDocument,
  { ...moveToPantry, subject: { key: 'pantryItemId', mints: true } },
);

// What the same writes change in the row store, while `localReplica` is on.
// Answers land as rows, so none has a `commit`.

type ListEdit = Pick<RowEdit, 'read' | 'patch'>;

/** The list's counts after `added` lines and `ticked` more bought. */
function moveListCounts(
  edit: ListEdit,
  listId: string,
  added: number,
  ticked: number,
): void {
  const list = edit.read(SHOPPING_LIST_TABLE, listId);
  if (!list) return;
  const totalItems = Math.max(0, list.totalItems + added);
  const completedItems = Math.min(
    totalItems,
    Math.max(0, list.completedItems + ticked),
  );
  edit.patch(SHOPPING_LIST_TABLE, listId, {
    totalItems,
    completedItems,
    remainingItems: totalItems - completedItems,
    completionRate: completionRateOf(completedItems, totalItems),
  });
}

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
      isCompleted: false,
      isTemplate: false,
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
    .select(SHOPPING_LIST_ITEM_TABLE, 'listId = ?', [listId])
    .map(line => line.id),
  collaboratorIds: read
    .select(SHOPPING_LIST_COLLABORATOR_TABLE, 'listId = ?', [listId])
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
  capture: (_read, variables, { given: { row, now }, reference }) => {
    const moved = movedLineOf(variables);
    return moved && row && now
      ? {
          stackRow: completeLocalStack(reference, moved.pantryItemId, row, now),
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
    edit.patch(SHOPPING_LIST_ITEM_TABLE, line.id, {
      purchaseInfo: {
        ...line.purchaseInfo,
        isPurchased: true,
        movedToPantryAt: now,
      },
      updatedAt: now,
    });
    if (!line.isPurchased) moveListCounts(edit, line.listId, 0, 1);
  },
  removes: ({ variables }) => {
    const moved = movedLineOf(variables);
    return moved?.removeFromList
      ? [{ table: SHOPPING_LIST_ITEM_TABLE.name, id: moved.lineId }]
      : [];
  },
};

export const LIST_ROW_MUTATORS: RowMutatorTable = {
  [operationNameOf(MoveShoppingItemToPantryDocument)]: moveToPantryMutator,
  [operationNameOf(AddItemToShoppingListDocument)]: addRowsMutator,
  [operationNameOf(UpdateShoppingListItemDocument)]: updateRowMutator,
  [operationNameOf(RemoveItemFromShoppingListDocument)]: removeRowsMutator,
  [operationNameOf(RemoveItemsFromShoppingListDocument)]: removeRowsMutator,
  [operationNameOf(CreateShoppingListDocument)]: createListMutator,
  [operationNameOf(DeleteShoppingListDocument)]: deleteListMutator,
  [operationNameOf(UpdateShoppingListDocument)]: listFieldsMutator,
  [operationNameOf(CompleteShoppingListDocument)]: listFieldsMutator,
  [operationNameOf(MarkShoppingListActiveDocument)]: listFieldsMutator,
  [operationNameOf(MarkShoppingListAsDefaultDocument)]: listFieldsMutator,
  [operationNameOf(MarkAsTemplateDocument)]: listFieldsMutator,
  [operationNameOf(CreateRecurringShoppingListDocument)]: listFieldsMutator,
  [operationNameOf(CancelRecurringDocument)]: listFieldsMutator,
  [operationNameOf(UpdateShoppingListReminderDocument)]: listFieldsMutator,
  [operationNameOf(DeleteShoppingListReminderDocument)]: listFieldsMutator,
};
