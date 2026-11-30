import type { ApolloCache, OperationVariables } from '@apollo/client';
import { bindLocalWrite } from '#apollo/pendingWrites/bindLocalWrite';
import type {
  RowEdit,
  RowMutator,
  RowMutatorTable,
  RowRead,
} from '#apollo/rowStore/rowWrites';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { ListStatus, StoreDepartment } from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';
import {
  heldItemDepartment,
  type LocalShoppingListItem,
} from '#entities/shoppingList/items';
import type {
  AddRowsInputs,
  CreateListInputs,
  RemoveRowsInputs,
  UpdateRowInputs,
} from '#entities/shoppingList/localWrites';
import { entityFields } from '#apollo/pendingWrites/entityFields';
import {
  addRows,
  createList,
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
} from './listRows.generated';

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

// What the same writes change in the row store, while `listRowStore` is on.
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
    completionRate: totalItems === 0 ? 0 : completedItems / totalItems,
  });
}

/** A line a create adds, in the row's own shape, until the server answers. */
/** Each new line's aisle from its catalog item, read as the write is made. */
type LineDepartments = {
  departments?: Readonly<Record<string, StoreDepartment>>;
};

function departmentsOf(
  reference: ApolloCache,
  rows: readonly LocalShoppingListItem[] = [],
): Record<string, StoreDepartment> {
  const departments: Record<string, StoreDepartment> = {};
  for (const row of rows) {
    const department = heldItemDepartment(reference, row.itemId);
    if (department) departments[row.id] = department;
  }
  return departments;
}

function localLine(
  listId: string,
  line: LocalShoppingListItem,
  now: string,
  department: StoreDepartment | undefined,
) {
  return {
    id: line.id,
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
    storeDepartment: department ?? StoreDepartment.Other,
    storeDepartmentOverride: null,
    purchaseInfo: {
      __typename: 'ShoppingListItemPurchaseInfo',
      isPurchased: false,
      movedToPantryAt: null,
    },
    item: line.itemId ? { __typename: 'Item', id: line.itemId } : null,
    unit: line.unitId ? { __typename: 'Unit', id: line.unitId } : null,
  };
}

function addLines(
  edit: RowEdit,
  listId: string,
  lines: readonly LocalShoppingListItem[],
  now: string,
  departments: LineDepartments['departments'] = {},
): void {
  const added = lines.filter(
    line => !edit.read(SHOPPING_LIST_ITEM_TABLE, line.id),
  );
  added.forEach(line =>
    edit.put(
      SHOPPING_LIST_ITEM_TABLE,
      localLine(listId, line, now, departments[line.id]),
    ),
  );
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

const addRowsMutator: RowMutator<AddRowsInputs & LineDepartments> = {
  capture: (_read, _variables, { given, reference }) => ({
    departments: departmentsOf(reference, given.rows),
  }),
  apply: (edit, { inputs: { listId, rows, now, departments } }) =>
    addLines(edit, listId, rows, now, departments),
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

const createListMutator: RowMutator<CreateListInputs & LineDepartments> = {
  capture: (_read, _variables, { given, reference }) => ({
    departments: departmentsOf(reference, given.rows),
  }),
  apply: (edit, { inputs: { list, owner, rows, now, departments } }) => {
    // With no identity there is no ownership row: the list waits for its answer.
    if (!owner) return;
    if (!edit.read(SHOPPING_LIST_TABLE, list.id)) {
      edit.put(SHOPPING_LIST_TABLE, {
        id: list.id,
        version: 1,
        name: list.name,
        isDefault: list.isDefault ?? false,
        homeId: list.homeId ?? null,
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
        updatedAt: now,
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
      });
    }
    addLines(edit, list.id, rows, now, departments);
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

/** What each local-first list write changes in the row store. */
export const LIST_ROW_MUTATORS: RowMutatorTable = {
  [operationNameOf(AddItemToShoppingListDocument)]: addRowsMutator,
  [operationNameOf(UpdateShoppingListItemDocument)]: updateRowMutator,
  [operationNameOf(RemoveItemFromShoppingListDocument)]: removeRowsMutator,
  [operationNameOf(RemoveItemsFromShoppingListDocument)]: removeRowsMutator,
  [operationNameOf(CreateShoppingListDocument)]: createListMutator,
  [operationNameOf(DeleteShoppingListDocument)]: deleteListMutator,
};
