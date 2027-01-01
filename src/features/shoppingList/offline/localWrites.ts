import { heldLineItems } from '#entities/item/heldItem';
import { completeLocalStacks } from '#entities/pantryItem/localStackRow';
import { firstNonBlank } from '#domain/firstNonBlank';
import { moneyOf } from '#entities/currency/moneyData';
import { landStack, landStacks } from '#entities/pantryItem/packageRows';
import { takingDefault } from '#replica/oneDefault';
import { columnFieldsOf } from '#replica/rowTables';
import {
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
  keepElements,
  keptIds,
  rowsAmong,
} from '#apollo/offlineQueue/failedElements';
import type { RowEdit, RowKey, RowMutator, RowRead } from '#replica/rowWrites';
import {
  extractMutationPayload,
  refusedElementsOf,
  type MutationErrorTypename,
} from '#apollo/utils/mutationPayload';
import {
  movedLinesOf,
  reconcileBatchMoveReplay,
  reconcileMovedLinesReplay,
  reconcileShoppingAddReplay,
  reconcileShoppingCreateReplay,
  tellUnmovedLines,
} from './replayReconcilers';
import {
  ListStatus,
  StoreDepartment,
  type BulkRemoveItemsFromShoppingListInput,
  type DeleteShoppingListInput,
} from '#graphql/generated/schemaTypes';
import { unitsReadIn } from '#entities/unit/unitData';
import { addedLineFields } from './editedLineFields';
import { restatedFigures } from './lineFigures';
import { landLines } from './landedLines';
import { inTheLineUnit } from './replayPreparers';
import { isRecord } from '#utils/isRecord';
import { movedLineId } from '#features/shoppingList/utils/movedLineId';
import { preferredCurrency } from '#store/preferenceAccessors';
import {
  awaitsPantry,
  boughtQuantity,
} from '#entities/shoppingList/domain/listLine';
import type { LocalShoppingListItem } from '#entities/shoppingList/items';
import type {
  AddRowsInputs,
  CorrectStoreInputs,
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
  BulkDeleteShoppingListsDocument,
  BulkRemoveItemsFromShoppingListDocument,
  BulkUpdateShoppingListItemNotesDocument,
  CancelShoppingListRecurrenceDocument,
  CompleteShoppingListDocument,
  CorrectPurchasedItemsStoreDocument,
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
  shoppingListRows,
  SHOPPING_LIST_DEFAULTS,
  SHOPPING_LIST_ITEM_DEFAULTS,
  type ShoppingListFields,
  type ShoppingListItemFields,
  type ShoppingListItemRow,
  type ShoppingListRow,
} from '#entities/shoppingList/listRows.generated';
import { inputIdsOf } from '#apollo/pendingWrites/inputId';
import { settleGone, settleGoneRow } from '#apollo/pendingWrites/rowRemovals';
import { rowsOfShoppingList } from './listRowFeed';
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

// What each write changes in the replica's rows. An answer lands as rows; a
// store correction's states no line, so it alone has a `commit`.

/** New lines and lists, complete in the row's shape, taken as the write is made. */
type CompletedLines = {
  lines?: readonly ShoppingListItemFields[];
  /** The rows are only on this phone, so what a line joins is its to decide. */
  ownsRows?: boolean;
};
type CompletedList = CompletedLines & { listRow?: ShoppingListFields };

/**
 * A line a create adds, complete until the server answers: what the create
 * knows, else what the online tier and the device's rows (`held`) hold of its
 * catalog item, else the table's default. It is shelved where its item is (the
 * API's rule).
 */
function completeLine(
  cache: ApolloCache,
  held: ReturnType<typeof heldLineItems>,
  listId: string,
  line: LocalShoppingListItem,
  now: string,
): ShoppingListItemFields {
  const { fields, records } = SHOPPING_LIST_ITEM_DEFAULTS;
  const item = line.itemId
    ? cachedRecord(cache, ListFeed_LineItemFragmentDoc, {
        ...records.item,
        ...held.get(line.itemId),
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
    quantity: localLineQuantity(
      null,
      line.quantity ?? 1,
      line.unitId ?? line.sent?.quantity?.unit.id ?? '',
    ),
    quantityInput: line.quantityInput ?? null,
    unitLabel: line.unitLabel ?? null,
    categoryName: line.categoryName ?? null,
    notes: line.notes ?? null,
    positionKey: line.positionKey ?? '',
    storeDepartment: item?.storeDepartment ?? StoreDepartment.Other,
    storeDepartmentOverride: null,
    item,
    ...(line.sent && addedLineFields(cache, line.sent, line.labels)),
  };
}

function completeLines(
  read: RowRead,
  cache: ApolloCache,
  listId: string | undefined,
  { rows = [], now }: Partial<Pick<AddRowsInputs, 'rows' | 'now'>>,
): ShoppingListItemFields[] {
  if (!listId || !now) return [];
  const held = heldLineItems(
    read,
    rows.flatMap(({ itemId }) => itemId ?? []),
  );
  return rows.map(line => completeLine(cache, held, listId, line, now));
}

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
    description: list.description ?? null,
    tags: [...(list.tags ?? [])],
    ...(list.budgetAmount && {
      budgetAmount: { __typename: 'CurrencyAmount', ...list.budgetAmount },
      currencyCode: list.budgetAmount.currencyCode,
    }),
    status: ListStatus.Active,
    isRecurring: false,
    isPublic: false,
    // The API tracks prices on a new list until it is told not to.
    isPriceTrackingEnabled: true,
    canMoveToPantry: homeId !== null,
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

/**
 * Puts new lines on their list. With a server each stands as its own row, as
 * the server decides what it joins; on a phone that owns its rows the list
 * holds a food once.
 */
function addLines(
  edit: RowEdit,
  listId: string,
  {
    lines = [],
    rows = [],
    ownsRows,
    isMove = false,
  }: CompletedLines & Partial<AddRowsInputs> & { isMove?: boolean },
): void {
  const added = lines.filter(
    line => !edit.read(SHOPPING_LIST_ITEM_TABLE, line.id),
  );
  if (ownsRows) {
    const { made, reopened } = landLines(edit, listId, added, rows, isMove);
    moveListCounts(edit, listId, made, -reopened);
  } else {
    added.forEach(line => edit.put(SHOPPING_LIST_ITEM_TABLE, line));
    moveListCounts(edit, listId, added.length, 0);
  }
  for (const { priceEstimate } of added) {
    const price = priceEstimate.unitPrice;
    if (price) priceListIn(edit, listId, price.money.currencyCode);
  }
}

const lineKey = (id: string): RowKey => ({
  table: SHOPPING_LIST_ITEM_TABLE.name,
  id,
});

const inputOf = (variables: OperationVariables): Record<string, unknown> =>
  isRecord(variables.input) ? variables.input : {};

const addRowsMutator: RowMutator<AddRowsInputs & CompletedLines> = {
  captures: ['lines'],
  capture: (read, _variables, { given, cache, ownsRows }) => ({
    lines: completeLines(read, cache, given.listId, given),
    ownsRows,
  }),
  apply: (edit, { inputs }) => addLines(edit, inputs.listId, inputs),
};

/**
 * A line's purchase after a tick, an un-tick or a recorded amount. An un-tick
 * ends the purchase, so its facts go with it, as the API clears them, and so
 * does the size of the packages bought (`updateRowMutator`).
 */
function purchasedAs(
  line: ShoppingListItemRow,
  {
    isPurchased,
    paid,
    store,
    by,
    now,
  }: NonNullable<UpdateRowInputs['purchase']>,
): ShoppingListItemFields['purchaseInfo'] {
  if (!isPurchased) return SHOPPING_LIST_ITEM_DEFAULTS.fields.purchaseInfo;
  return {
    ...line.purchaseInfo,
    ...(!line.isPurchased && {
      isPurchased,
      purchasedAt: now,
      movedToPantryAt: null,
      purchasedBy: by ?? null,
      store: store ?? null,
    }),
    ...paid,
  };
}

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
      const { quantity } = changed;
      edit.patch(SHOPPING_LIST_ITEM_TABLE, id, {
        // Its figures are for one of its unit, so a new unit restates them.
        ...(quantity &&
          quantity.unitId !== line.quantity?.unitId &&
          restatedFigures(line, quantity.unitId, unitsReadIn(edit), {
            statesEstimate: changed.priceEstimate !== undefined,
          })),
        ...changed,
      });
      const price = changed.priceEstimate?.unitPrice;
      if (price) priceListIn(edit, line.listId, price.money.currencyCode);
    }
    if (!purchase) return;
    const flips = purchase.isPurchased !== line.isPurchased;
    if (!flips && !purchase.paid) return;
    edit.patch(SHOPPING_LIST_ITEM_TABLE, id, {
      purchaseInfo: purchasedAs(line, purchase),
      ...(!purchase.isPurchased && { packageSize: null }),
      updatedAt: purchase.now,
    });
    const price = purchase.paid?.unitPrice;
    if (price) priceListIn(edit, line.listId, price.money.currencyCode);
    if (flips) {
      moveListCounts(edit, line.listId, 0, purchase.isPurchased ? 1 : -1);
    }
  },
};

const removeRowsMutator: RowMutator<RemoveRowsInputs> = {
  removes: ({ variables }) =>
    inputIdsOf(variables).map(id => ({
      table: SHOPPING_LIST_ITEM_TABLE.name,
      id,
    })),
  apply: (edit, { variables, inputs: { listId } }) => {
    const lines = inputIdsOf(variables).flatMap(id => {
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

/** The lines a batch's answer refused. */
const refusedLineIds = (data: unknown): string[] =>
  refusedElementsOf(extractMutationPayload(data)).flatMap(
    ({ result: { shoppingListItemId: id } }) =>
      typeof id === 'string' ? [id] : [],
  );

/**
 * Bought lines not yet in the pantry were bought at another store: what was
 * bought, for how much and when, stays.
 */
const correctStoreMutator: RowMutator<CorrectStoreInputs> = {
  apply: (edit, { variables, inputs: { store } }) => {
    for (const id of inputIdsOf(variables)) {
      const line = edit.read(SHOPPING_LIST_ITEM_TABLE, id);
      if (line && awaitsPantry(line)) {
        edit.patch(SHOPPING_LIST_ITEM_TABLE, id, {
          purchaseInfo: { ...line.purchaseInfo, store },
        });
      }
    }
  },
  commit: ({ read }, { variables, inputs: { store } }, data) => {
    const refused = refusedLineIds(data);
    return inputIdsOf(variables).flatMap(id => {
      const line = refused.includes(id)
        ? null
        : read(SHOPPING_LIST_ITEM_TABLE, id);
      return line && awaitsPantry(line)
        ? [
            {
              table: SHOPPING_LIST_ITEM_TABLE.name,
              row: { id, purchaseInfo: { ...line.purchaseInfo, store } },
            },
          ]
        : [];
    });
  },
};

/** The note each line of a batch takes, as its input states it. */
const lineNotesOf = (
  variables: OperationVariables,
): { id: string; notes: string }[] => {
  const { lineNotes } = inputOf(variables);
  return Array.isArray(lineNotes)
    ? lineNotes.flatMap((entry: unknown) =>
        isRecord(entry) &&
        typeof entry.id === 'string' &&
        typeof entry.notes === 'string'
          ? [{ id: entry.id, notes: entry.notes }]
          : [],
      )
    : [];
};

const lineNotesMutator: RowMutator = {
  apply: (edit, { variables }) => {
    for (const { id, notes } of lineNotesOf(variables)) {
      edit.patch(SHOPPING_LIST_ITEM_TABLE, id, { notes });
    }
  },
};

/** The other lists `ownerId` owns that hold their default. */
const otherDefaults = (
  read: RowRead,
  ownerId: string | undefined,
  id: string,
) =>
  read
    .select(shoppingListRows, eq(shoppingListRows.isDefault, true))
    .filter(
      list =>
        list.id !== id &&
        list.ownerships.some(({ userId }) => userId === ownerId),
    );

const createListMutator: RowMutator<CreateListInputs & CompletedList> = {
  captures: ['listRow', 'lines'],
  capture: (read, _variables, { given, cache, ownsRows }) => ({
    listRow: completeList(cache, given),
    lines: completeLines(read, cache, given.list?.id, given),
    ownsRows,
  }),
  apply: (edit, { inputs }) => {
    const { list, listRow } = inputs;
    if (!listRow) return;
    if (!edit.read(SHOPPING_LIST_TABLE, list.id)) {
      edit.put(SHOPPING_LIST_TABLE, listRow);
    }
    addLines(edit, list.id, inputs);
  },
};

type DeleteListInputs = {
  /** The rows are only on this phone, so the next default is its to choose. */
  ownsRows?: boolean;
};

/** The list changed last of those in use, the only ones the server passes it to. */
const nextDefaultOf = (
  lists: readonly ShoppingListRow[],
): ShoppingListRow | undefined =>
  lists
    .filter(list => list.status === ListStatus.Active)
    .sort(
      (a, b) =>
        b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id),
    )[0];

/** Each list goes with its lines and collaborators, which its answer leaves out. */
const deleteListsMutator: RowMutator<DeleteListInputs> = {
  capture: (_read, _variables, { ownsRows }) => ({ ownsRows }),
  apply: (edit, { variables, inputs: { ownsRows } }) => {
    const ids = inputIdsOf(variables);
    const tookDefault = ids.some(
      id => edit.read(SHOPPING_LIST_TABLE, id)?.isDefault,
    );
    for (const id of ids) {
      edit
        .select(shoppingListItemRows, eq(shoppingListItemRows.listId, id))
        .forEach(line => edit.remove(SHOPPING_LIST_ITEM_TABLE, line.id));
      edit
        .select(
          shoppingListCollaboratorRows,
          eq(shoppingListCollaboratorRows.listId, id),
        )
        .forEach(collaborator =>
          edit.remove(SHOPPING_LIST_COLLABORATOR_TABLE, collaborator.id),
        );
      edit.remove(SHOPPING_LIST_TABLE, id);
    }
    // With a server the next default is its to choose, and its feed's to state.
    if (!ownsRows || !tookDefault) return;
    const next = nextDefaultOf(edit.select(shoppingListRows));
    if (next) edit.patch(SHOPPING_LIST_TABLE, next.id, { isDefault: true });
  },
  removes: ({ variables }) =>
    inputIdsOf(variables).map(id => ({ table: SHOPPING_LIST_TABLE.name, id })),
};

/** Fields on one list row: settings, completion, template, recurrence, reminders. */
const listFieldsMutator = entityFieldsMutator([SHOPPING_LIST_TABLE]);

/** A change of a list's own fields, compared with the list as the server holds it. */
const listStateConflict: ConflictRead<EntityFieldsInputs> = {
  typename: 'ShoppingList',
  query: ShoppingListForConflictDocument,
  changed: ({ fields }) => fields,
};
const listStateBinding = {
  rows: listFieldsMutator,
  conflict: listStateConflict,
};

/** What a completion that moves its unbought lines takes, and what it captures. */
type CompleteListInputs = EntityFieldsInputs & {
  /** The account's currency, which a list with none of its own prices in. */
  accountCurrency?: string;
  /** The list's lines as it was completed, and the ids of those it moves. */
  lineIds?: readonly string[];
  movedLineIds?: readonly string[];
  now?: string;
  ownsRows?: boolean;
};

/** The two lists of a completion that moves its unbought lines. */
function unboughtMoveOf(
  variables: OperationVariables,
): { sourceId: string; targetId: string } | null {
  const { id, moveUnboughtToShoppingListId: targetId } = inputOf(variables);
  return typeof id === 'string' && typeof targetId === 'string'
    ? { sourceId: id, targetId }
    : null;
}

/**
 * An unbought line as its move copies it: what to buy, where and for what. An
 * estimate stays behind between two currencies, and a store between two homes.
 */
const movedCopyOf = (
  line: ShoppingListItemRow,
  { source, target }: Record<'source' | 'target', ShoppingListRow>,
  { accountCurrency, now = '' }: CompleteListInputs,
): ShoppingListItemFields => {
  const { fields } = SHOPPING_LIST_ITEM_DEFAULTS;
  const currencyOf = (list: ShoppingListRow) =>
    list.currencyCode ?? accountCurrency;
  return {
    ...line,
    id: movedLineId(target.id, line.id),
    shoppingList: {
      ...line.shoppingList,
      id: target.id,
      version: target.version,
    },
    priceEstimate:
      currencyOf(source) === currencyOf(target)
        ? line.priceEstimate
        : fields.priceEstimate,
    storeInfo:
      source.homeId === target.homeId ? line.storeInfo : fields.storeInfo,
    // Priced at the other list's store, which the answer states.
    suggestedPrice: null,
    purchaseInfo: fields.purchaseInfo,
    addedBy: null,
    lastEditedBy: null,
    createdAt: now,
    updatedAt: now,
    version: fields.version,
  };
};

/**
 * A completion, and the move of what was not bought to another list, as one
 * write: what is unbought is read as the write applies, so a line ticked
 * before it stays with its shop.
 */
const completeListMutator: RowMutator<CompleteListInputs> = {
  capture: (read, variables, { ownsRows }) => {
    const move = unboughtMoveOf(variables);
    if (!move) return {};
    const lines = read.select(
      shoppingListItemRows,
      eq(shoppingListItemRows.listId, move.sourceId),
    );
    return {
      ownsRows,
      accountCurrency: preferredCurrency(),
      now: new Date().toISOString(),
      lineIds: lines.map(({ id }) => id),
      movedLineIds: lines
        .filter(line => !line.isPurchased)
        .map(({ id }) => movedLineId(move.targetId, id)),
    };
  },
  apply: (edit, write) => {
    listFieldsMutator.apply(edit, write);
    const { variables, inputs } = write;
    const move = unboughtMoveOf(variables);
    const source = move && edit.read(SHOPPING_LIST_TABLE, move.sourceId);
    const target = move && edit.read(SHOPPING_LIST_TABLE, move.targetId);
    if (!source || !target) return;
    const unbought = edit.select(
      shoppingListItemRows,
      and(
        eq(shoppingListItemRows.listId, source.id),
        eq(shoppingListItemRows.isPurchased, false),
      ),
    );
    addLines(edit, target.id, {
      lines: unbought.map(line =>
        movedCopyOf(line, { source, target }, inputs),
      ),
      ownsRows: inputs.ownsRows,
      isMove: true,
    });
    unbought.forEach(({ id }) => edit.remove(SHOPPING_LIST_ITEM_TABLE, id));
    moveListCounts(edit, source.id, -unbought.length, 0);
  },
  // One refused, or bought on another device since, is still on its list.
  keeps: ({ inputs: { lineIds = [] } }, data) => {
    const results = movedLinesOf(data);
    const gone = new Set(
      results.flatMap(({ lineId, landed }) => (landed ? [lineId] : [])),
    );
    return [...lineIds, ...results.map(({ lineId }) => lineId)]
      .filter(id => !gone.has(id))
      .map(lineKey);
  },
};

/** What each local-first list write changes in the row store. */
type CompletedMove = { stackRow?: PantryItemFields; ownsRows?: boolean };

/** A moved line leaves its list, or stays on it bought and stamped. */
function settleMovedLine(
  edit: RowEdit,
  line: Pick<ShoppingListItemRow, 'id' | 'listId' | 'isPurchased'>,
  now: string,
  leaves: boolean,
): void {
  if (!leaves) {
    markLineBought(edit, line.id, now, { movedToPantry: true });
    return;
  }
  edit.remove(SHOPPING_LIST_ITEM_TABLE, line.id);
  moveListCounts(edit, line.listId, -1, line.isPurchased ? -1 : 0);
}

/**
 * A move to the pantry, one write over two scopes: the stack it makes, and
 * the line, which leaves the list or stays on it bought and stamped, as the
 * server does. One write, so a refusal restores both and a replay moves once.
 */
const moveToPantryMutator: RowMutator<MoveToPantryInputs & CompletedMove> = {
  captures: ['stackRow'],
  capture: (read, variables, context) => {
    const { row, now } = context.given;
    const moved = movedLineOf(variables);
    if (!moved || !row || !now) return {};
    const line = read.read(SHOPPING_LIST_ITEM_TABLE, moved.lineId);
    const stack = {
      id: moved.pantryItemId,
      row: { ...row, store: line?.purchaseInfo.store },
    };
    const [stackRow] = completeLocalStacks(read, context, [stack], now);
    return { stackRow, ownsRows: context.ownsRows };
  },
  apply: (edit, { variables, inputs: { stackRow, now, notes, ownsRows } }) => {
    const moved = movedLineOf(variables);
    if (!moved) return;
    if (stackRow) landStack(edit, stackRow, { ownsRows, notes });
    const line = edit.read(SHOPPING_LIST_ITEM_TABLE, moved.lineId);
    if (!line) return;
    settleMovedLine(edit, line, now, !!moved.shouldRemoveFromList);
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
    refusedRows: keepElements('items', (inputs, { kept }) => {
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
    rows: takingDefault(
      SHOPPING_LIST_TABLE,
      (read, { list, owner }) =>
        list?.isDefault && owner ? otherDefaults(read, owner.id, list.id) : [],
      createListMutator,
    ),
    prepare: withCurrentUnits,
    mergeReporter: reconcileShoppingCreateReplay,
    refusedRows: (mutation, places) => {
      const listId: unknown = inputOf(mutation.variables).id;
      if (typeof listId !== 'string') return null;
      const narrowed = keepElements('items', (inputs, { kept }) => {
        const ids = keptIds(kept, 'id');
        return {
          listId,
          rows: rowsAmong(inputs.rows, ids),
          lines: rowsAmong(inputs.lines, ids),
          now: inputs.now,
        };
      })(mutation, places);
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
/** The input that keeps a list with a line on it, and what refuses it then. */
const ONLY_IF_EMPTY = 'onlyIfEmpty' satisfies keyof DeleteShoppingListInput;
const NOT_EMPTY = 'ConflictError' satisfies MutationErrorTypename;
export const deleteShoppingListWrite = defineRowWrite(
  DeleteShoppingListDocument,
  {
    rows: deleteListsMutator,
    gone: settleGone(rowsOfShoppingList),
    isAnswer: (variables, code) =>
      code === NOT_EMPTY && inputOf(variables)[ONLY_IF_EMPTY] === true,
  },
);
export const bulkDeleteShoppingListsWrite = defineRowWrite(
  BulkDeleteShoppingListsDocument,
  {
    subject: { key: 'ids', deletes: true },
    rows: deleteListsMutator,
    refusedRows: keepElements('ids', inputs => inputs),
  },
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
  {
    subject: { deletes: true },
    rows: removeRowsMutator,
    prepare: asQueued,
    gone: settleGoneRow(SHOPPING_LIST_ITEM_TABLE),
  },
);
/** The versions a removal states, beside the ids of its lines. */
const LINE_VERSIONS =
  'versions' satisfies keyof BulkRemoveItemsFromShoppingListInput;
export const bulkRemoveItemsFromShoppingListWrite = defineRowWrite(
  BulkRemoveItemsFromShoppingListDocument,
  {
    subject: { key: 'ids', deletes: true, versions: LINE_VERSIONS },
    rows: removeRowsMutator,
    refusedRows: keepElements('ids', inputs => inputs, LINE_VERSIONS),
  },
);
export const correctPurchasedItemsStoreWrite = defineRowWrite(
  CorrectPurchasedItemsStoreDocument,
  {
    subject: { key: 'ids' },
    rows: correctStoreMutator,
    refusedRows: keepElements('ids', inputs => inputs),
  },
);
export const bulkUpdateShoppingListItemNotesWrite = defineRowWrite(
  BulkUpdateShoppingListItemNotesDocument,
  {
    subject: { key: 'lineNotes' },
    rows: lineNotesMutator,
    refusedRows: keepElements('lineNotes', inputs => inputs),
  },
);
export const updateShoppingListWrite = defineRowWrite(
  UpdateShoppingListDocument,
  listStateBinding,
);
export const completeShoppingListWrite = defineRowWrite(
  CompleteShoppingListDocument,
  {
    conflict: listStateConflict,
    rows: completeListMutator,
    makes: ({ movedLineIds = [] }) => movedLineIds,
    // A tick still on its way settles first, or its line moves as unbought.
    reads: ({ lineIds = [] }) => lineIds,
    mergeReporter: reconcileMovedLinesReplay,
    settled: tellUnmovedLines,
  },
);
export const markShoppingListAsActiveWrite = defineRowWrite(
  MarkShoppingListAsActiveDocument,
  listStateBinding,
);
export const markShoppingListAsDefaultWrite = defineRowWrite(
  MarkShoppingListAsDefaultDocument,
  {
    ...listStateBinding,
    rows: takingDefault(
      SHOPPING_LIST_TABLE,
      (read, { entity }) => {
        const list = entity && read.read(SHOPPING_LIST_TABLE, entity.id);
        return list
          ? otherDefaults(read, list.ownerships[0]?.userId, list.id)
          : [];
      },
      listFieldsMutator,
    ),
  },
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
  move: Parameters<typeof localMoveRow>[0] & { notes?: string | undefined },
): MoveToPantryInputs => ({
  row: localMoveRow(move),
  notes: firstNonBlank(move.notes) ?? null,
  now: new Date().toISOString(),
});

/** A moved line's stock names the store its purchase does. */
const RESTS_ON_STORE = [CorrectPurchasedItemsStoreDocument];

export const moveShoppingItemToPantryWrite = defineRowWrite(
  MoveShoppingItemToPantryDocument,
  {
    subject: { key: 'pantryItemId', mints: true },
    restsOn: RESTS_ON_STORE,
    rows: moveToPantryMutator,
    // `pantryItemId` is a HINT, honoured only when the move creates a stack:
    // a pantry that already stocks the item restocks that stack, by its id.
    mergeReporter: adoptAnsweredStack('pantryItemId'),
  },
);

/** What a batch move takes: the moment it was made. */
export type MovePurchasedInputs = { now: string };

/** The stacks a batch move makes, one per line it moves, complete. */
type CompletedPurchasedMove = {
  stackRows?: PantryItemFields[];
  ownsRows?: boolean;
};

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

/** The lines a batch move moves on the phone, each with the stack made for it. */
function linesMovedBy(
  variables: OperationVariables,
  stackRows: readonly PantryItemFields[] = [],
) {
  const minted = new Map(stackRows.map(row => [row.id, row]));
  return purchasedLinesOf(variables).flatMap(({ lineId, pantryItemId }) => {
    const stackRow = minted.get(pantryItemId);
    return stackRow ? [{ lineId, stackRow }] : [];
  });
}

/** Whether a batch move takes the lines it moves off their list. */
const leavesList = (variables: OperationVariables): boolean =>
  inputOf(variables).shouldRemoveFromList === true;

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

/**
 * A batch move: each line it sends bought and not yet moved goes to the home's
 * default pantry as the single move lands it, its bought amount in its own
 * unit, and leaves the list or stays on it stamped, as the move asks. A line
 * moved before is the server's to answer again, so it changes nothing here.
 */
const movePurchasedMutator: RowMutator<
  MovePurchasedInputs & CompletedPurchasedMove
> = {
  captures: ['stackRows'],
  capture: (read, variables, context) => {
    const { now } = context.given;
    const { shoppingListId: listId } = inputOf(variables);
    const pantryId =
      typeof listId === 'string' ? defaultPantryIdOf(read, listId) : undefined;
    if (!pantryId || !now) return { stackRows: [] };
    const stacks = purchasedLinesOf(variables).flatMap(
      ({ lineId, pantryItemId: id }) => {
        const line = read.read(SHOPPING_LIST_ITEM_TABLE, lineId);
        if (
          !line?.isPurchased ||
          line.listId !== listId ||
          line.purchaseInfo.movedToPantryAt
        ) {
          return [];
        }
        const paid = line.purchaseInfo.unitPrice;
        const quantity = boughtQuantity(
          line.purchaseInfo.purchasedQuantity?.value,
          line.quantity?.value,
        );
        const row = {
          ...localMoveRow({
            item: { itemName: line.itemName, item: line.item, unit: null },
            pantryId,
            amount: {
              measured: { quantity, unitId: lineUnitIdOf(line) },
            },
          }),
          // Its price is for one of the line's own unit, as the amount is.
          costPerUnit: paid && moneyOf(paid.money),
          store: line.purchaseInfo.store,
        };
        return [{ id, row }];
      },
    );
    return {
      ownsRows: context.ownsRows,
      stackRows: completeLocalStacks(read, context, stacks, now),
    };
  },
  apply: (edit, { variables, inputs: { stackRows, now, ownsRows } }) => {
    const moved = linesMovedBy(variables, stackRows);
    landStacks(
      edit,
      moved.map(({ stackRow }) => stackRow),
      { ownsRows },
    );
    const leaves = leavesList(variables);
    for (const { lineId } of moved) {
      const line = edit.read(SHOPPING_LIST_ITEM_TABLE, lineId);
      if (line) settleMovedLine(edit, line, now, leaves);
    }
  },
  // Not every line sent: the server leaves one moved before where it is.
  removes: ({ variables, inputs: { stackRows } }) =>
    leavesList(variables)
      ? linesMovedBy(variables, stackRows).map(({ lineId }) => lineKey(lineId))
      : [],
  // A line that failed is still on the server's list.
  keeps: (_write, data) => refusedLineIds(data).map(lineKey),
};

export const movePurchasedItemsToPantryWrite = defineRowWrite(
  MovePurchasedItemsToPantryDocument,
  {
    subject: { key: 'lines', rowKey: 'pantryItemId', mints: true },
    restsOn: RESTS_ON_STORE,
    rows: movePurchasedMutator,
    mergeReporter: reconcileBatchMoveReplay,
    refusedRows: keepElements('lines', (inputs, { kept }) => ({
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
  bulkDeleteShoppingListsWrite,
  updateShoppingListItemWrite,
  removeItemFromShoppingListWrite,
  bulkRemoveItemsFromShoppingListWrite,
  correctPurchasedItemsStoreWrite,
  bulkUpdateShoppingListItemNotesWrite,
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
