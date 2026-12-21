import { completeLocalStack } from '#entities/pantryItem/localStackRow';
import { columnFieldsOf } from '#replica/rowTables';
import {
  PANTRY_ITEM_TABLE,
  pantryRows,
  type PantryItemFields,
} from '#entities/pantryItem/pantryRows.generated';
import type { ApolloCache, OperationVariables } from '@apollo/client';
import { and, eq } from 'drizzle-orm';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import {
  asQueued,
  withCurrentUnits,
} from '#apollo/offlineQueue/replayPreparation';
import { adoptAnsweredStack } from '#entities/pantryItem/answeredStack';
import {
  keepFailedElements,
  keptIds,
  rowsAmong,
} from '#apollo/offlineQueue/failedElements';
import type { RowEdit, RowMutator, RowRead } from '#replica/rowWrites';
import {
  reconcileBatchMoveReplay,
  reconcileShoppingAddReplay,
  reconcileShoppingCreateReplay,
} from './replayReconcilers';
import { ListStatus, StoreDepartment } from '#graphql/generated/schemaTypes';
import { inTheLineUnit } from './replayPreparers';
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
  comparedLineFields,
  listLineConflict,
  movedLineOf,
} from '#entities/shoppingList/localWrites';
import {
  AddItemToShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  CancelShoppingListRecurrenceDocument,
  CompleteShoppingListDocument,
  UpdateShoppingListRecurrenceDocument,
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
  SHOPPING_LIST_DEFAULTS,
  SHOPPING_LIST_ITEM_DEFAULTS,
  type ShoppingListFields,
  type ShoppingListItemFields,
} from '#entities/shoppingList/listRows.generated';
import {
  markLineBought,
  moveListCounts,
  priceListIn,
} from '#entities/shoppingList/listRowEdits';
import { cachedRecord } from '#replica/cachedRecord';
import { localMoveRow } from '#entities/shoppingList/localMove';
import {
  ListFeed_LineItemFragmentDoc,
  ListFeed_OwnerFragmentDoc,
} from './listFeed.generated';
import {
  entityFieldsMutator,
  type EntityFieldsInputs,
} from '#replica/entityFieldsMutator';
import type { ConflictRead } from '#apollo/pendingWrites/types';
import { ShoppingListForConflictDocument } from './shoppingListConflict.generated';
import { MovePurchasedItemsToPantryDocument } from '#features/shoppingList/hooks/useBatchMoveToPantry.generated';
import {
  lineUnitIdOf,
  localLineQuantity,
} from '#entities/shoppingList/lineQuantity';

// What each write changes in the replica's rows. Answers land as rows, so
// none has a `commit`.

/** New lines and lists, complete in the row's shape, taken as the write is made. */
type CompletedLines = { lines?: readonly ShoppingListItemFields[] };
type CompletedList = CompletedLines & { listRow?: ShoppingListFields };

/**
 * A line a create adds, complete until the server answers: what the create
 * knows, else what the online tier holds of its catalog item and unit, else
 * the table's default. It is shelved where its item is (the API's rule).
 */
function completeLine(
  cache: ApolloCache,
  listId: string,
  line: LocalShoppingListItem,
  now: string,
): ShoppingListItemFields {
  const { fields, records } = SHOPPING_LIST_ITEM_DEFAULTS;
  const item = line.itemId
    ? cachedRecord(cache, ListFeed_LineItemFragmentDoc, {
        ...records.item,
        id: line.itemId,
      })
    : null;
  return {
    ...fields,
    id: line.id,
    createdAt: now,
    updatedAt: now,
    shoppingList: { ...fields.shoppingList, id: listId },
    itemName: line.itemName,
    quantity: localLineQuantity(null, line.quantity ?? 1, line.unitId ?? ''),
    quantityInput: line.quantityInput ?? null,
    unitLabel: line.unitLabel ?? null,
    categoryName: line.categoryName ?? null,
    notes: line.notes ?? null,
    positionKey: line.positionKey ?? '',
    storeDepartment: item?.storeDepartment ?? StoreDepartment.Other,
    storeDepartmentOverride: null,
    purchaseInfo: {
      ...fields.purchaseInfo,
      isPurchased: false,
      movedToPantryAt: null,
    },
    item,
  };
}

const completeLines = (
  cache: ApolloCache,
  listId: string | undefined,
  { rows = [], now }: Partial<Pick<AddRowsInputs, 'rows' | 'now'>>,
): ShoppingListItemFields[] =>
  listId && now ? rows.map(line => completeLine(cache, listId, line, now)) : [];

/** A list a create makes, complete the same way, its owner's profile included. */
function completeList(
  cache: ApolloCache,
  { list, owner, now }: Partial<CreateListInputs>,
): ShoppingListFields | undefined {
  // With no identity there is no ownership row: the list waits for its answer.
  if (!list || !owner || !now) return undefined;
  const { fields, records } = SHOPPING_LIST_DEFAULTS;
  const homeId = list.homeId ?? null;
  return {
    ...fields,
    id: list.id,
    updatedAt: now,
    name: list.name,
    isDefault: list.isDefault ?? false,
    homeId,
    home: homeId ? { ...records.home, id: homeId } : null,
    status: ListStatus.Active,
    isRecurring: false,
    isPublic: false,
    canMoveToPantry: true,
    totalItems: 0,
    completedItems: 0,
    remainingItems: 0,
    completionPercent: 0,
    ownerships: [
      {
        ...records.ownerships,
        id: `${list.id}:${owner.id}`,
        userId: owner.id,
        user: {
          ...cachedRecord(cache, ListFeed_OwnerFragmentDoc, {
            ...records.ownerships.user,
            id: owner.id,
          }),
          email: owner.email ?? null,
          displayName: owner.displayName ?? null,
        },
      },
    ],
  };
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
  capture: (_read, _variables, { given, cache }) => ({
    lines: completeLines(cache, given.listId, given),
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
    const { purchaseInfo, ...fields } = line;
    return {
      baseline: comparedLineFields({
        ...fields,
        purchaseInfo: { isPurchased: purchaseInfo.isPurchased },
      }),
    };
  },
  apply: (edit, { variables, inputs: { fields, purchase } }) => {
    const { id } = inputOf(variables);
    if (typeof id !== 'string') return;
    const line = edit.read(SHOPPING_LIST_ITEM_TABLE, id);
    if (!line) return;
    if (fields) {
      const changed = columnFieldsOf(SHOPPING_LIST_ITEM_TABLE, fields);
      edit.patch(SHOPPING_LIST_ITEM_TABLE, id, changed);
      const price = changed.priceEstimate?.unitPrice;
      if (price) priceListIn(edit, line.listId, price.money.currencyCode);
    }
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
  capture: (_read, _variables, { given, cache }) => ({
    listRow: completeList(cache, given),
    lines: completeLines(cache, given.list?.id, given),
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

/** A change of a list's own state, compared with the list as the server holds it. */
const listStateConflict: ConflictRead<EntityFieldsInputs> = {
  typename: 'ShoppingList',
  query: ShoppingListForConflictDocument,
  changed: ({ fields }) => fields,
};
const listStateBinding = {
  rows: listFieldsMutator,
  conflict: listStateConflict,
};

/** What each local-first list write changes in the row store. */
type CompletedMove = { stackRow?: PantryItemFields };

/**
 * A move to the pantry, one write over two scopes: the stack it makes, and
 * the line, which leaves the list or stays on it bought and stamped, as the
 * server does. One write, so a refusal restores both and a replay moves once.
 */
const moveToPantryMutator: RowMutator<MoveToPantryInputs & CompletedMove> = {
  captures: ['stackRow'],
  capture: (read, variables, { given: { row, now }, cache }) => {
    const moved = movedLineOf(variables);
    return moved && row && now
      ? {
          stackRow: completeLocalStack(
            read,
            cache,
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
    if (moved.shouldRemoveFromList) {
      edit.remove(SHOPPING_LIST_ITEM_TABLE, line.id);
      moveListCounts(edit, line.listId, -1, line.isPurchased ? -1 : 0);
      return;
    }
    markLineBought(edit, line.id, now, { movedToPantry: true });
  },
  removes: ({ variables }) => {
    const moved = movedLineOf(variables);
    return moved?.shouldRemoveFromList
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
    refusedRows: keepFailedElements('items', (inputs, { kept }) => {
      const ids = keptIds(kept, 'id');
      return {
        ...inputs,
        rows: rowsAmong(inputs.rows, ids),
        lines: rowsAmong(inputs.lines, ids),
      };
    }),
  },
);
export const createShoppingListWrite = defineRowWrite(
  CreateShoppingListDocument,
  {
    rows: createListMutator,
    prepare: withCurrentUnits,
    mergeReporter: reconcileShoppingCreateReplay,
    refusedRows: (mutation, payload) => {
      const listId: unknown = inputOf(mutation.variables).id;
      if (typeof listId !== 'string') return null;
      const narrowed = keepFailedElements('items', (inputs, { kept }) => {
        const ids = keptIds(kept, 'id');
        return {
          listId,
          rows: rowsAmong(inputs.rows, ids),
          lines: rowsAmong(inputs.lines, ids),
          now: inputs.now,
        };
      })(mutation, payload);
      if (!narrowed) return null;
      // A create resent for a list that exists is refused, so its lines go on
      // as an add to it.
      return {
        mutation: AddItemToShoppingListDocument,
        variables: {
          input: {
            shoppingListId: listId,
            items: inputOf(narrowed.variables).items,
          },
        },
        pendingWrite: narrowed.pendingWrite,
      };
    },
  },
);
export const deleteShoppingListWrite = defineRowWrite(
  DeleteShoppingListDocument,
  { rows: deleteListMutator },
);
export const updateShoppingListItemWrite = defineRowWrite(
  UpdateShoppingListItemDocument,
  {
    // A pull confirming the row has put it where the server has it.
    settlesFromFeed: true,
    conflict: listLineConflict,
    rows: updateRowMutator,
    prepare: inTheLineUnit,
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
  listStateBinding,
);
export const markShoppingListAsActiveWrite = defineRowWrite(
  MarkShoppingListAsActiveDocument,
  listStateBinding,
);
export const markShoppingListAsDefaultWrite = defineRowWrite(
  MarkShoppingListAsDefaultDocument,
  listStateBinding,
);
export const markShoppingListAsTemplateWrite = defineRowWrite(
  MarkShoppingListAsTemplateDocument,
  listStateBinding,
);
export const createRecurringShoppingListWrite = defineRowWrite(
  UpdateShoppingListRecurrenceDocument,
  listStateBinding,
);
export const cancelRecurringWrite = defineRowWrite(
  CancelShoppingListRecurrenceDocument,
  listStateBinding,
);
export const updateShoppingListReminderWrite = defineRowWrite(
  UpdateShoppingListReminderDocument,
  listStateBinding,
);
export const deleteShoppingListReminderWrite = defineRowWrite(
  DeleteShoppingListReminderDocument,
  listStateBinding,
);
/** What a move shows until the server answers: the stack it makes. */
export const moveToPantryInputs = (
  move: Parameters<typeof localMoveRow>[0],
): MoveToPantryInputs => ({
  row: localMoveRow(move),
  now: new Date().toISOString(),
});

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

/** What a batch move takes: the moment it was made. */
export type MovePurchasedInputs = { now: string };

/** The stacks a batch move makes, one per line it moves, complete. */
type CompletedPurchasedMove = { stackRows?: PantryItemFields[] };

/** Each line a batch move sends, and the stack it mints for it. */
function purchasedLinesOf(
  variables: OperationVariables,
): { lineId: string; pantryItemId: string }[] {
  const { lines } = inputOf(variables);
  return Array.isArray(lines)
    ? lines.flatMap((line: unknown) =>
        isRecord(line) &&
        typeof line.shoppingListItemId === 'string' &&
        typeof line.pantryItemId === 'string'
          ? [
              {
                lineId: line.shoppingListItemId,
                pantryItemId: line.pantryItemId,
              },
            ]
          : [],
      )
    : [];
}

/** The pantry a list's batch move stocks: its home's default, as the API picks it. */
function defaultPantryIdOf(read: RowRead, listId: string): string | undefined {
  const homeId = read.read(SHOPPING_LIST_TABLE, listId)?.homeId;
  if (!homeId) return undefined;
  const [pantry] = read.select(
    pantryRows,
    and(eq(pantryRows.homeId, homeId), eq(pantryRows.isDefault, true)),
  );
  return pantry?.id;
}

/** An amount the API counts: neither unset nor zero. */
const counted = (value: number | null): number | undefined =>
  value === null || value === 0 ? undefined : value;

/**
 * A batch move: each line it sends bought and not yet moved goes to the home's
 * default pantry as the single move lands it, its bought amount in its own
 * unit, and stays on the list stamped moved. A line moved before is the
 * server's to answer again, so it changes nothing here.
 */
const movePurchasedMutator: RowMutator<
  MovePurchasedInputs & CompletedPurchasedMove
> = {
  captures: ['stackRows'],
  capture: (read, variables, { given: { now }, cache }) => {
    const { shoppingListId: listId } = inputOf(variables);
    const pantryId =
      typeof listId === 'string' ? defaultPantryIdOf(read, listId) : undefined;
    if (!pantryId || !now) return { stackRows: [] };
    return {
      stackRows: purchasedLinesOf(variables).flatMap(
        ({ lineId, pantryItemId }) => {
          const line = read.read(SHOPPING_LIST_ITEM_TABLE, lineId);
          if (
            !line?.isPurchased ||
            line.listId !== listId ||
            line.purchaseInfo.movedToPantryAt
          ) {
            return [];
          }
          const quantity =
            counted(line.purchaseInfo.purchasedQuantity?.value ?? null) ??
            counted(line.quantity?.value ?? null) ??
            1;
          const row = localMoveRow({
            item: { itemName: line.itemName, item: line.item, unit: null },
            pantryId,
            amount: {
              measured: { quantity, unitId: lineUnitIdOf(line.quantity) },
            },
          });
          return [completeLocalStack(read, cache, pantryItemId, row, now)];
        },
      ),
    };
  },
  apply: (edit, { variables, inputs: { stackRows = [], now } }) => {
    const minted = new Map(stackRows.map(row => [row.id, row]));
    for (const { lineId, pantryItemId } of purchasedLinesOf(variables)) {
      const stackRow = minted.get(pantryItemId);
      if (!stackRow) continue;
      if (!edit.read(PANTRY_ITEM_TABLE, stackRow.id)) {
        edit.put(PANTRY_ITEM_TABLE, stackRow);
      }
      markLineBought(edit, lineId, now, { movedToPantry: true });
    }
  },
};

export const movePurchasedItemsToPantryWrite = defineRowWrite(
  MovePurchasedItemsToPantryDocument,
  {
    subject: { key: 'lines', rowKey: 'pantryItemId', mints: true },
    rows: movePurchasedMutator,
    mergeReporter: reconcileBatchMoveReplay,
    refusedRows: keepFailedElements('lines', (inputs, { kept }) => ({
      ...inputs,
      stackRows: rowsAmong(inputs.stackRows, keptIds(kept, 'pantryItemId')),
    })),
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
  movePurchasedItemsToPantryWrite,
];
