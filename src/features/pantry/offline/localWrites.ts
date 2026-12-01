/**
 * What each pantry write changes on the device, as a pending layer. The server's
 * answer writes its own rows; `commit` adds what it cannot state.
 */
import type {
  ApolloCache,
  OperationVariables,
  Reference,
} from '@apollo/client';
import { rowBaseline } from '#apollo/pendingWrites/conflictRead';
import { inputIdOf } from '#apollo/pendingWrites/inputId';
import {
  entityFields,
  type EntityFieldsInputs,
} from '#apollo/pendingWrites/entityFields';
import type { ConflictRead, LocalWrite } from '#apollo/pendingWrites/types';
import { writeEntityFields } from '#apollo/utils/localFirstFields';
import { isHeld } from '#apollo/utils/writeLocalEntity';
import {
  BatchStatus,
  ExpiryKind,
  ItemCondition,
} from '#graphql/generated/schemaTypes';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { isRecord } from '#utils/isRecord';
import { todayKey } from '#utils/dateUtils';
import {
  PantryItemConflict_PantryItemFragmentDoc,
  PantryItemForConflictDocument,
} from './pantryItemConflict.generated';
import {
  addPantryItemLocally,
  addToPantryItemsCache,
  carriesPantryCount,
  dropPantryItem,
  hidePantryItem,
  listAnsweredPantryItem,
  showLocalPantryItem,
  type PantryItemRef,
} from '#entities/pantryItem/items';
import {
  addPantryToHomeCache,
  removeOptimisticPantry,
  writeLocalPantry,
} from '#features/pantry/cache/pantry';
import {
  dateActiveBatches,
  dropBatchesPage,
  moveDueBatches,
  typedExpiryKind,
  isBatchesPage,
  writeRestatedBatches,
} from '#entities/pantryItem/restatedStack';
import {
  bumpStock,
  countNewBatch,
  drawInside,
  moveContentsTo,
  rememberConsumeUnit,
  writeHeldStock,
} from '#entities/pantryItem/stock';
import type { LocalPantryItem } from '#entities/pantryItem/writeLocalPantryItem';
import { bindLocalWrite } from '#apollo/pendingWrites/bindLocalWrite';
import {
  AdjustPantryItemQuantityDocument,
  ConvertExpiredToWasteDocument,
  CorrectPantryItemPackageSizeDocument,
  CreatePantryDocument,
  CreatePantryItemDocument,
  CreatePantryItemUsageDocument,
  DeletePantryDocument,
  DeletePantryItemDocument,
  MarkPantryAsDefaultDocument,
  OpenPantryItemBatchDocument,
  RestockPantryItemDocument,
  UpdatePantryDocument,
  UpdatePantryItemDocument,
  UpdatePantryItemQuantityDocument,
  WastePantryItemBatchDocument,
} from '#features/pantry/graphql/pantry.generated';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import type { ReferenceReader } from '#apollo/pendingWrites/localEffects';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  PANTRY_ROW_TABLES,
  PANTRY_TABLE,
  type PantryItemFields,
} from '#entities/pantryItem/pantryRows.generated';
import {
  bumpStockFields,
  drawInsideFields,
  heldStockAt,
  heldStockFields,
  readingOf,
} from '#entities/pantryItem/stockRows';
import { knownLocalPantryItem } from '#entities/pantryItem/writeLocalPantryItem';
import { WriteLocalPantryItem_RowFragmentDoc } from '#entities/pantryItem/writeLocalPantryItem.generated';
import { isLowOnStock } from '#entities/pantryItem/stockDisplay';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import { columnFieldsOf } from '#replica/rowTables';
import type {
  RowEdit,
  RowMutator,
  RowMutatorTable,
  RowRead,
} from '#replica/rowWrites';

const stackRef = (id: string): PantryItemRef => ({
  __typename: 'PantryItem',
  id,
});

const idOf = (value: unknown): string | undefined =>
  isRecord(value) && typeof value.id === 'string' ? value.id : undefined;

/**
 * The stack a write names. Read from its variables, which the queue moves onto
 * the survivor when the server merges a stack.
 */
function stackOf(variables: OperationVariables): PantryItemRef | null {
  const input: unknown = variables.input;
  if (!isRecord(input)) return null;
  const id = idOf({ id: input.pantryItemId ?? input.id });
  return id ? stackRef(id) : null;
}

/** The stack a delta landed on: the payload's own, else its ledger row's. */
export const answeredStack = (payload: Record<string, unknown>): unknown =>
  isRecord(payload.pantryItem)
    ? payload.pantryItem
    : isRecord(payload.pantryItemUsage)
    ? payload.pantryItemUsage.pantryItem
    : undefined;

/**
 * A delta queued against a stack the server has since merged lands on the
 * survivor, which the answer names (USM-3): the merged row goes, and the
 * survivor is listed.
 */
function leaveMergedStack(
  cache: ApolloCache,
  queuedId: string,
  payload: unknown,
): void {
  if (!isRecord(payload)) return;
  const servedId = idOf(answeredStack(payload));
  const pantryId = idOf(payload.pantry);
  if (!servedId || servedId === queuedId || !pantryId) return;
  const countsSettled = carriesPantryCount(payload.pantry, pantryId);
  dropPantryItem(cache, pantryId, queuedId, { countsSettled });
  addPantryItemLocally(cache, pantryId, stackRef(servedId), { countsSettled });
}

export type CreateItemInputs = { row: LocalPantryItem; now: string };

export const createItem: LocalWrite<CreateItemInputs> = {
  apply(cache, { variables, inputs: { row, now } }) {
    const stack = stackOf(variables);
    if (stack) showLocalPantryItem(cache, stack, row, now);
  },
  commit(cache, { variables, inputs: { row } }, data) {
    const stack = stackOf(variables);
    if (!stack) return;
    listAnsweredPantryItem(cache, row.pantryId, stack.id, appliedPayload(data));
  },
};

export type SetStockInputs = {
  /** What the stack holds; absent when only the server can convert the figure. */
  held?: number;
  /** How that amount shows, when it was given in a unit the stack shows in. */
  shown?: Parameters<typeof writeHeldStock>[3];
  remainingNetWeight?: number;
  now: string;
};

export const setStock: LocalWrite<SetStockInputs> = {
  apply(
    cache,
    { variables, inputs: { held, shown, remainingNetWeight, now } },
  ) {
    const stack = stackOf(variables);
    if (!stack || held === undefined || !isHeld(cache, stack)) return;
    writeEntityFields(cache, stack, {
      quantity: held,
      remainingNetWeight,
      updatedAt: now,
    });
    writeHeldStock(cache, stack.id, held, shown);
  },
};

/**
 * A stock check's rows, as found: what each stack holds now, absolute, or null
 * where the answer moves nothing (still have) or only the server can say; with
 * `remainingNetWeight`, what its packages were found to hold, in its own unit.
 */
export type StockCheckInputs = {
  pantryId: string;
  rows: readonly {
    pantryItemId: string;
    /** What a refusal names the row by. */
    itemName: string;
    held: number | null;
    remainingNetWeight?: number;
    /** A Still good on a date that has come: where it moves, from `today`. */
    stillGood?: { today: string; expiresOn: string; expiryKind: ExpiryKind };
  }[];
  now: string;
};

/**
 * A stack vouched for: its due packages move on, and what had expired is good
 * again. The stack keeps the date of its soonest package, which may not be due.
 */
function stillGoodStack(
  cache: ApolloCache,
  stack: PantryItemRef,
  move: NonNullable<StockCheckInputs['rows'][number]['stillGood']>,
  now: string,
): void {
  const dated = moveDueBatches(cache, stack.id, move.today, move) ?? move;
  writeEntityFields(cache, stack, {
    expiresOn: dated.expiresOn,
    expiryKind: dated.expiryKind,
    earliestBatchExpiresOn: dated.expiresOn,
    updatedAt: now,
  });
  clearExpired(cache, stack);
}

/** No stock past its date: what had expired is good again, as the server re-reads it. */
function clearExpired(cache: ApolloCache, stack: PantryItemRef): void {
  cache.modify<{ condition: ItemCondition }>({
    id: cache.identify(stack),
    fields: {
      condition: condition =>
        condition === ItemCondition.Expired ? ItemCondition.Good : condition,
    },
  });
}

/** The server checks only stacks that hold stock, so an emptied one leaves. */
export function leaveStockCheck(
  cache: ApolloCache,
  pantryId: string,
  emptied: ReadonlySet<string>,
): void {
  cache.modify({
    id: cache.identify({ __typename: 'Pantry', id: pantryId }),
    fields: {
      stockToConfirm(existing: readonly Reference[], { readField }) {
        return existing.filter(
          row => !emptied.has(readField<string>('id', row) ?? ''),
        );
      },
    },
  });
}

export const recordStockCheck: LocalWrite<StockCheckInputs> = {
  apply(cache, { inputs: { pantryId, rows, now } }) {
    const emptied = new Set<string>();
    for (const { pantryItemId, held, remainingNetWeight, stillGood } of rows) {
      const stack = stackRef(pantryItemId);
      if (stillGood && isHeld(cache, stack)) {
        stillGoodStack(cache, stack, stillGood, now);
      }
      if (held === null || !isHeld(cache, stack)) continue;
      moveContentsTo(cache, pantryItemId, held);
      writeEntityFields(cache, stack, {
        quantity: held,
        remainingNetWeight,
        updatedAt: now,
      });
      writeHeldStock(cache, pantryItemId, held);
      if (held === 0) emptied.add(pantryItemId);
    }
    if (emptied.size > 0) leaveStockCheck(cache, pantryId, emptied);
  },
  // Each package moves by its own step, which only the answer knows.
  commit(cache, { inputs: { rows } }) {
    for (const { pantryItemId, stillGood } of rows) {
      if (stillGood) dropBatchesPage(cache, pantryItemId);
    }
  },
};

type StockDeltaInputs = {
  /** In tracking units; null when only the server can convert the amount. */
  delta: number | null;
  now: string;
};

export type DrawStockInputs = StockDeltaInputs & {
  /** The amount as stated, which may be in what a package holds. */
  stated?: { amount: number; unitId: string } | null;
  /** The unit a use remembers; waste leaves the stack's alone. */
  usedUnitId?: string | null;
  /** A use taken from this batch alone, which moves with its stack. */
  batchId?: string | null;
};

/**
 * A use drawn from one batch, as the server draws it: the batch is opened, and
 * emptied it is depleted. What opening does to its date is the server's.
 */
function drawBatch(
  cache: ApolloCache,
  batchId: string,
  delta: number,
  now: string,
): void {
  const id = cache.identify({ __typename: 'PantryItemBatch', id: batchId });
  if (!id) return;
  const left = (held: number) => Math.max(0, held + delta);
  cache.modify<{
    quantity: number;
    status: BatchStatus;
    depletedAt: string | null;
    isOpened: boolean;
    openedAt: string | null;
  }>({
    id,
    fields: {
      quantity: held => left(held),
      status: (status, { readField }) =>
        left(readField('quantity') ?? 0) === 0 ? BatchStatus.Depleted : status,
      depletedAt: (at, { readField }) =>
        left(readField('quantity') ?? 0) === 0 ? now : at,
      isOpened: () => true,
      openedAt: at => at ?? now,
    },
  });
}

export const drawStock: LocalWrite<DrawStockInputs> = {
  apply(
    cache,
    { variables, inputs: { delta, stated, usedUnitId, batchId, now } },
  ) {
    const stack = stackOf(variables);
    if (!stack) return;
    if (delta !== null) {
      bumpStock(cache, stack.id, delta, now);
      if (batchId) drawBatch(cache, batchId, delta, now);
    } else if (stated) {
      drawInside(cache, stack.id, stated.amount, stated.unitId, now);
    }
    if (usedUnitId) rememberConsumeUnit(cache, stack.id, usedUnitId);
  },
  // The answer states no batch: which ones a use drew on, their dates once
  // opened and their versions are read again, as after a restock.
  commit(cache, { variables }, data) {
    const stack = stackOf(variables);
    if (!stack) return;
    leaveMergedStack(cache, stack.id, appliedPayload(data));
    dropBatchesPage(cache, stack.id);
  },
};

export type WasteBatchInputs = {
  /** The batch's stack, which loses what the batch held. */
  pantryItemId: string;
  /** What the batch held, in the stack's tracking unit. */
  held: number;
  now: string;
};

/** A whole batch thrown out: it is wasted, and its stack holds that much less. */
export const wasteBatch: LocalWrite<WasteBatchInputs> = {
  subject: { key: 'batchId' },
  // It moves its stack, so it stays behind that stack's writes.
  orderedBy: ({ inputs: { pantryItemId } }) => pantryItemId,
  apply(cache, { variables, inputs: { pantryItemId, held, now } }) {
    const input: unknown = variables.input;
    const batchId =
      isRecord(input) && typeof input.batchId === 'string'
        ? input.batchId
        : null;
    const batch = batchId && { __typename: 'PantryItemBatch', id: batchId };
    if (!batch || !isHeld(cache, batch)) return;
    writeEntityFields(cache, batch, {
      status: BatchStatus.Wasted,
      quantity: 0,
      depletedAt: now,
    });
    if (!isHeld(cache, stackRef(pantryItemId))) return;
    bumpStock(cache, pantryItemId, -held, now);
    cache.modify<{ activeBatchCount: number }>({
      id: cache.identify(stackRef(pantryItemId)),
      fields: { activeBatchCount: count => Math.max(0, count - 1) },
    });
  },
  // The answer states the stack, not the batch: the batches are read again.
  commit(cache, { inputs: { pantryItemId } }, data) {
    leaveMergedStack(cache, pantryItemId, appliedPayload(data));
    dropBatchesPage(cache, pantryItemId);
  },
};

export type AddStockInputs = StockDeltaInputs & {
  pantryId?: string;
  contents?: Parameters<typeof bumpStock>[4];
};

export const addStock: LocalWrite<AddStockInputs> = {
  apply(cache, { variables, inputs: { delta, now, contents } }) {
    const stack = stackOf(variables);
    if (!stack) return;
    if (delta !== null) bumpStock(cache, stack.id, delta, now, contents);
    countNewBatch(cache, stack.id);
  },
  commit(cache, { variables, inputs: { pantryId } }, data) {
    const stack = stackOf(variables);
    const payload: unknown = appliedPayload(data);
    if (!stack || !isRecord(payload)) return;
    leaveMergedStack(cache, stack.id, payload);
    dropBatchesPage(cache, stack.id);
    // Lists a stack the pantry's reads have not brought, such as an emptied one.
    const servedId = idOf(answeredStack(payload));
    if (pantryId && servedId) {
      addToPantryItemsCache(cache, pantryId, stackRef(servedId));
    }
  },
};

export type DiscardExpiredInputs = {
  /** A batchless stack goes whole; a batched one on the server's recompute. */
  whole: boolean;
  now: string;
};

export const discardExpired: LocalWrite<DiscardExpiredInputs> = {
  apply(cache, { variables, inputs: { whole, now } }) {
    const stack = stackOf(variables);
    if (!stack || !whole || !isHeld(cache, stack)) return;
    writeEntityFields(cache, stack, {
      quantity: 0,
      condition: ItemCondition.Spoiled,
      updatedAt: now,
    });
    writeHeldStock(cache, stack.id, 0);
  },
  commit(cache, { variables }, data) {
    const stack = stackOf(variables);
    const payload: unknown = appliedPayload(data);
    if (!stack || !isRecord(payload)) return;
    leaveMergedStack(cache, stack.id, payload);
    if (isBatchesPage(payload.batchesConnection)) {
      writeRestatedBatches(cache, stack.id, payload.batchesConnection);
    }
  },
};

export type RemoveItemInputs = { pantryId: string };

export const removeItem: LocalWrite<RemoveItemInputs> = {
  apply(cache, { variables, inputs: { pantryId } }) {
    const stack = stackOf(variables);
    if (stack) hidePantryItem(cache, pantryId, stack.id);
  },
  // The answer names the row, which puts it back in the server's data.
  commit(cache, { variables, inputs: { pantryId } }, data) {
    const stack = stackOf(variables);
    if (!stack) return;
    const payload: unknown = appliedPayload(data);
    dropPantryItem(cache, pantryId, stack.id, {
      countsSettled:
        isRecord(payload) && carriesPantryCount(payload.pantry, pantryId),
    });
  },
};

export type CreatePantryInputs = {
  pantry: {
    id: string;
    homeId: string;
    name: string;
    description?: string | null;
    isDefault?: boolean | null;
  };
  today: string;
};

export const createPantry: LocalWrite<CreatePantryInputs> = {
  apply(cache, { inputs: { pantry, today } }) {
    const row = { __typename: 'Pantry', id: pantry.id };
    if (!isHeld(cache, row)) {
      writeLocalPantry(cache, pantry.id, pantry, today);
    }
    addPantryToHomeCache(cache, pantry.homeId, {
      __typename: 'Pantry',
      id: pantry.id,
    });
  },
  // The server's answer names the home, and its row is what is listed.
  commit(cache, { inputs: { pantry } }, data) {
    const payload: unknown = appliedPayload(data);
    const answered = isRecord(payload) ? payload.pantry : undefined;
    const homeId = isRecord(answered) ? answered.homeId : undefined;
    addPantryToHomeCache(
      cache,
      typeof homeId === 'string' ? homeId : pantry.homeId,
      { __typename: 'Pantry', id: pantry.id },
    );
  },
};

export type RemovePantryInputs = { homeId?: string | null };

export const removePantry: LocalWrite<RemovePantryInputs> = {
  apply(cache, { variables, inputs: { homeId } }) {
    const id = inputIdOf(variables);
    if (homeId && id) {
      removeOptimisticPantry(cache, homeId, id, { evictEntity: false });
    }
  },
  commit(cache, { variables, inputs: { homeId } }) {
    const id = inputIdOf(variables);
    if (homeId && id) removeOptimisticPantry(cache, homeId, id);
  },
};

const pantryRowConflict: ConflictRead<EntityFieldsInputs> = {
  typename: 'PantryItem',
  query: PantryItemForConflictDocument,
  fragment: PantryItemConflict_PantryItemFragmentDoc,
  changed: ({ fields }) => fields,
};

/** The date an update sets: undefined when it leaves the date alone. */
function expiryOf(variables: OperationVariables): string | null | undefined {
  const input: unknown = variables.input;
  if (!isRecord(input) || !('expiresOn' in input)) return undefined;
  return typeof input.expiresOn === 'string' ? input.expiresOn : null;
}

type PantryRowInputs = EntityFieldsInputs & {
  /** The day the edit was made: a date not before it has expired nothing. */
  today?: string;
};

// A date edit moves every active batch's date with the stack's, and the answer
// restates the batches.
export const updatePantryRow: LocalWrite<PantryRowInputs> = {
  ...entityFields,
  keyed: true,
  conflict: pantryRowConflict,
  capture: (cache, variables) => ({
    baseline: rowBaseline(cache, pantryRowConflict, variables),
    today: todayKey(),
  }),
  apply(cache, write) {
    entityFields.apply(cache, write);
    const stack = stackOf(write.variables);
    const expiresOn = expiryOf(write.variables);
    if (!stack || expiresOn === undefined) return;
    writeEntityFields(cache, stack, { expiryKind: typedExpiryKind(expiresOn) });
    if (dateActiveBatches(cache, stack.id, expiresOn)) {
      writeEntityFields(cache, stack, { earliestBatchExpiresOn: expiresOn });
    }
    const { today } = write.inputs;
    if (expiresOn === null || (today && expiresOn >= today)) {
      clearExpired(cache, stack);
    }
  },
  commit(cache, { variables }, data) {
    const stack = stackOf(variables);
    const payload: unknown = appliedPayload(data);
    if (!stack || !isRecord(payload)) return;
    if (isBatchesPage(payload.batchesConnection)) {
      writeRestatedBatches(cache, stack.id, payload.batchesConnection);
    }
  },
};

// Each document this feature sends as a local write, bound to its write.
export const createPantryItemWrite = bindLocalWrite(
  CreatePantryItemDocument,
  createItem,
);
export const updatePantryItemWrite = bindLocalWrite(
  UpdatePantryItemDocument,
  updatePantryRow,
);
export const updatePantryItemQuantityWrite = bindLocalWrite(
  UpdatePantryItemQuantityDocument,
  { ...setStock, subject: { key: 'pantryItemId' } },
);
export const adjustPantryItemQuantityWrite = bindLocalWrite(
  AdjustPantryItemQuantityDocument,
  setStock,
);
export const recordPantryStockCheckWrite = bindLocalWrite(
  RecordPantryStockCheckDocument,
  {
    ...recordStockCheck,
    subject: { key: 'entries', rowKey: 'pantryItemId' },
  },
);
export const deletePantryItemWrite = bindLocalWrite(
  DeletePantryItemDocument,
  removeItem,
);
export const createPantryItemUsageWrite = bindLocalWrite(
  CreatePantryItemUsageDocument,
  { ...drawStock, subject: { key: 'pantryItemId' } },
);
export const restockPantryItemWrite = bindLocalWrite(
  RestockPantryItemDocument,
  addStock,
);
export const convertExpiredToWasteWrite = bindLocalWrite(
  ConvertExpiredToWasteDocument,
  { ...discardExpired, subject: { key: 'pantryItemId' } },
);
export const openPantryItemBatchWrite = bindLocalWrite(
  OpenPantryItemBatchDocument,
  { ...entityFields, subject: { key: 'batchId' } },
);
export const wastePantryItemBatchWrite = bindLocalWrite(
  WastePantryItemBatchDocument,
  wasteBatch,
);
export const correctPantryItemPackageSizeWrite = bindLocalWrite(
  CorrectPantryItemPackageSizeDocument,
  entityFields,
);
export const createPantryWrite = bindLocalWrite(
  CreatePantryDocument,
  createPantry,
);
export const updatePantryWrite = bindLocalWrite(
  UpdatePantryDocument,
  entityFields,
);
export const deletePantryWrite = bindLocalWrite(
  DeletePantryDocument,
  removePantry,
);
export const markPantryAsDefaultWrite = bindLocalWrite(
  MarkPantryAsDefaultDocument,
  entityFields,
);

// What the same writes change in the replica's rows, while `localReplica` is on.
// An answer's rows (the stack, its pantry, a restated batch page) land as the
// server's on their own; the feed's pull after it brings what it leaves out
// (a batch a use drew, a stack the server merged away).

const stackIdOf = (variables: OperationVariables): string | null =>
  stackOf(variables)?.id ?? null;

const batchIdOf = (variables: OperationVariables): string | null => {
  const input: unknown = variables.input;
  return isRecord(input) && typeof input.batchId === 'string'
    ? input.batchId
    : null;
};

/** A stack's batches, removed with it. */
const removeBatchesOf = (edit: RowEdit, pantryItemId: string) => {
  for (const batch of edit.select(PANTRY_ITEM_BATCH_TABLE, 'pantryItemId = ?', [
    pantryItemId,
  ])) {
    edit.remove(PANTRY_ITEM_BATCH_TABLE, batch.id);
  }
};

type CompletedStack = { stackRow?: PantryItemFields };

/**
 * A created stack's row, complete until the server answers: what the create
 * knows, else what the online tier holds, else the schema's neutral, as
 * `writeLocalPantryItem` writes it to Apollo's cache.
 */
function completeStack(
  reference: ReferenceReader,
  variables: OperationVariables,
  { row, now }: Partial<CreateItemInputs>,
): CompletedStack {
  const id = stackIdOf(variables);
  if (!id || !row || !now) return {};
  const { neutral, neutralByType, quantity, unitId, known } =
    knownLocalPantryItem(id, row, now);
  const { usageRecordsConnection: _usage, ...stack } = reference.complete({
    fragment: WriteLocalPantryItem_RowFragmentDoc,
    fragmentName: 'writeLocalPantryItem_row',
    neutral,
    neutralByType,
    known,
  });
  return {
    stackRow: {
      ...stack,
      amountLeft: readingOf(stack.unit, quantity, unitId),
    },
  };
}

const createItemRows: RowMutator<CreateItemInputs & CompletedStack> = {
  captures: ['stackRow'],
  capture: (_read, variables, { given, reference }) =>
    completeStack(reference, variables, given),
  apply: (edit, { inputs: { stackRow } }) => {
    if (stackRow && !edit.read(PANTRY_ITEM_TABLE, stackRow.id)) {
      edit.put(PANTRY_ITEM_TABLE, stackRow);
    }
  },
};

/** No stock past its date: what had expired is good again, as the server re-reads it. */
const goodAgain = (stack: PantryItemFields): Partial<PantryItemFields> =>
  stack.condition === ItemCondition.Expired
    ? { condition: ItemCondition.Good }
    : {};

// A date edit moves every active batch's date with the stack's, and the answer
// restates the batches.
const updateItemRows: RowMutator<PantryRowInputs> = {
  // What the person saw: a stale edit is compared with it (`conflictOutcome`).
  capture: (read, variables) => {
    const id = stackIdOf(variables);
    const stack = id ? read.read(PANTRY_ITEM_TABLE, id) : null;
    return { today: todayKey(), ...(stack && { baseline: { ...stack } }) };
  },
  apply: (edit, { variables, inputs: { entity, fields, today } }) => {
    if (!entity) return;
    edit.patch(
      PANTRY_ITEM_TABLE,
      entity.id,
      columnFieldsOf(PANTRY_ITEM_TABLE, fields),
    );
    const stack = edit.read(PANTRY_ITEM_TABLE, entity.id);
    if (!stack) return;
    // A new minimum moves what reads as low, by the API's one rule.
    edit.patch(PANTRY_ITEM_TABLE, entity.id, {
      isLowStock: isLowOnStock(stack),
    });
    const expiresOn = expiryOf(variables);
    if (expiresOn === undefined) return;
    const active = edit.select(
      PANTRY_ITEM_BATCH_TABLE,
      'pantryItemId = ? AND status = ?',
      [entity.id, BatchStatus.Active],
    );
    for (const batch of active) {
      edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
        expiresOn,
        expiresAtIsManual: true,
        expiryKind: typedExpiryKind(expiresOn),
      });
    }
    edit.patch(PANTRY_ITEM_TABLE, entity.id, {
      expiryKind: typedExpiryKind(expiresOn),
      ...(active.length > 0 && { earliestBatchExpiresOn: expiresOn }),
      ...((expiresOn === null || (today && expiresOn >= today)) &&
        goodAgain(stack)),
    });
  },
};

const setStockRows: RowMutator<SetStockInputs> = {
  apply: (
    edit,
    { variables, inputs: { held, shown, remainingNetWeight, now } },
  ) => {
    const id = stackIdOf(variables);
    const stack = id ? edit.read(PANTRY_ITEM_TABLE, id) : null;
    if (!id || !stack || held === undefined) return;
    const inside =
      remainingNetWeight === undefined ? {} : { remainingNetWeight };
    edit.patch(PANTRY_ITEM_TABLE, id, {
      quantity: held,
      ...inside,
      updatedAt: now,
      ...heldStockFields({ ...stack, ...inside }, held, shown),
    });
  },
};

/** The batches a Still good moves, and the date their stack keeps after. */
function stillGoodRows(
  edit: RowEdit,
  stack: PantryItemFields,
  move: NonNullable<StockCheckInputs['rows'][number]['stillGood']>,
  now: string,
): void {
  let earliest: { expiresOn: string; expiryKind: ExpiryKind } | null = null;
  for (const batch of edit.select(
    PANTRY_ITEM_BATCH_TABLE,
    'pantryItemId = ? AND status = ?',
    [stack.id, BatchStatus.Active],
  )) {
    if (!batch.expiresOn) continue;
    const due = batch.expiresOn <= move.today;
    if (due) {
      edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
        expiresOn: move.expiresOn,
        expiresAtIsManual: false,
        expiryKind: move.expiryKind,
      });
    }
    const dated = due
      ? move
      : {
          expiresOn: batch.expiresOn,
          expiryKind: batch.expiryKind ?? ExpiryKind.Label,
        };
    if (!earliest || dated.expiresOn < earliest.expiresOn) {
      earliest = { expiresOn: dated.expiresOn, expiryKind: dated.expiryKind };
    } else if (
      dated.expiresOn === earliest.expiresOn &&
      dated.expiryKind !== earliest.expiryKind
    ) {
      earliest = {
        expiresOn: earliest.expiresOn,
        expiryKind: ExpiryKind.Label,
      };
    }
  }
  const dated = earliest ?? move;
  edit.patch(PANTRY_ITEM_TABLE, stack.id, {
    expiresOn: dated.expiresOn,
    expiryKind: dated.expiryKind,
    earliestBatchExpiresOn: dated.expiresOn,
    updatedAt: now,
    ...goodAgain(stack),
  });
}

const stockCheckRows: RowMutator<StockCheckInputs> = {
  apply: (edit, { inputs: { rows, now } }) => {
    for (const { pantryItemId, held, remainingNetWeight, stillGood } of rows) {
      const stack = edit.read(PANTRY_ITEM_TABLE, pantryItemId);
      if (!stack) continue;
      if (stillGood) stillGoodRows(edit, stack, stillGood, now);
      if (held === null) continue;
      const after = edit.read(PANTRY_ITEM_TABLE, pantryItemId) ?? stack;
      edit.patch(PANTRY_ITEM_TABLE, pantryItemId, {
        ...heldStockAt(after, held, { remainingNetWeight }),
        updatedAt: now,
      });
    }
  },
};

const drawStockRows: RowMutator<DrawStockInputs> = {
  apply: (
    edit,
    { variables, inputs: { delta, stated, usedUnitId, batchId, now } },
  ) => {
    const id = stackIdOf(variables);
    const stack = id ? edit.read(PANTRY_ITEM_TABLE, id) : null;
    if (!id || !stack) return;
    if (delta !== null) {
      edit.patch(PANTRY_ITEM_TABLE, id, bumpStockFields(stack, delta, now));
      const batch = batchId
        ? edit.read(PANTRY_ITEM_BATCH_TABLE, batchId)
        : null;
      if (batch) {
        // As the server draws it: opened, and emptied it is depleted.
        const left = Math.max(0, batch.quantity + delta);
        edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
          quantity: left,
          ...(left === 0 && { status: BatchStatus.Depleted, depletedAt: now }),
          isOpened: true,
          openedAt: batch.openedAt ?? now,
        });
      }
    } else if (stated) {
      const drawn = drawInsideFields(stack, stated.amount, stated.unitId, now);
      if (drawn) edit.patch(PANTRY_ITEM_TABLE, id, drawn);
    }
    // The unit a use remembers, where the row holds it whole; else the answer states it.
    const used = [stack.unit, stack.displayUnit, stack.consumeUnit].find(
      unit => unit?.id === usedUnitId,
    );
    if (used) {
      edit.patch(PANTRY_ITEM_TABLE, id, {
        consumeUnit: {
          __typename: 'Unit',
          id: used.id,
          name: used.name,
          symbol: used.symbol,
          localizedSymbolForms: used.localizedSymbolForms,
        },
      });
    }
  },
};

/** A whole batch thrown out: it is wasted, and its stack holds that much less. */
const wasteBatchRows: RowMutator<WasteBatchInputs> = {
  apply: (edit, { variables, inputs: { pantryItemId, held, now } }) => {
    const batchId = batchIdOf(variables);
    if (!batchId || !edit.read(PANTRY_ITEM_BATCH_TABLE, batchId)) return;
    edit.patch(PANTRY_ITEM_BATCH_TABLE, batchId, {
      status: BatchStatus.Wasted,
      quantity: 0,
      depletedAt: now,
    });
    const stack = edit.read(PANTRY_ITEM_TABLE, pantryItemId);
    if (!stack) return;
    edit.patch(PANTRY_ITEM_TABLE, pantryItemId, {
      ...bumpStockFields(stack, -held, now),
      activeBatchCount: Math.max(0, stack.activeBatchCount - 1),
    });
  },
};

/** A restock: the stock moves with what its packages hold, and it is a batch of its own. */
const addStockRows: RowMutator<AddStockInputs> = {
  apply: (edit, { variables, inputs: { delta, now, contents } }) => {
    const id = stackIdOf(variables);
    const stack = id ? edit.read(PANTRY_ITEM_TABLE, id) : null;
    if (!id || !stack) return;
    edit.patch(PANTRY_ITEM_TABLE, id, {
      ...(delta !== null && bumpStockFields(stack, delta, now, contents)),
      activeBatchCount: stack.activeBatchCount + 1,
    });
  },
};

const discardExpiredRows: RowMutator<DiscardExpiredInputs> = {
  apply: (edit, { variables, inputs: { whole, now } }) => {
    const id = stackIdOf(variables);
    const stack = id ? edit.read(PANTRY_ITEM_TABLE, id) : null;
    // A batched stack moves on the server's recompute, which its answer states.
    if (!id || !stack || !whole) return;
    edit.patch(PANTRY_ITEM_TABLE, id, {
      quantity: 0,
      condition: ItemCondition.Spoiled,
      updatedAt: now,
      ...heldStockFields(stack, 0),
    });
  },
};

const removeItemRows: RowMutator<RemoveItemInputs> = {
  apply: (edit, { variables }) => {
    const id = stackIdOf(variables);
    if (!id) return;
    removeBatchesOf(edit, id);
    edit.remove(PANTRY_ITEM_TABLE, id);
  },
  removes: ({ variables }) => {
    const id = stackIdOf(variables);
    return id ? [{ table: PANTRY_ITEM_TABLE.name, id }] : [];
  },
};

const createPantryRows: RowMutator<CreatePantryInputs> = {
  apply: (edit, { inputs: { pantry } }) => {
    if (edit.read(PANTRY_TABLE, pantry.id)) return;
    edit.put(PANTRY_TABLE, {
      id: pantry.id,
      version: 1,
      homeId: pantry.homeId,
      name: pantry.name,
      description: pantry.description ?? null,
      isDefault: pantry.isDefault ?? false,
    });
  },
};

const removePantryRows: RowMutator<RemovePantryInputs> = {
  apply: (edit, { variables }) => {
    const id = inputIdOf(variables);
    if (!id) return;
    for (const stack of edit.select(PANTRY_ITEM_TABLE, 'pantryId = ?', [id])) {
      removeBatchesOf(edit, stack.id);
      edit.remove(PANTRY_ITEM_TABLE, stack.id);
    }
    edit.remove(PANTRY_TABLE, id);
  },
  removes: ({ variables }) => {
    const id = inputIdOf(variables);
    return id ? [{ table: PANTRY_TABLE.name, id }] : [];
  },
};

/** The other pantries of `pantryId`'s home that hold the default. */
const displacedDefaults = (read: RowRead, pantryId: string) => {
  const pantry = read.read(PANTRY_TABLE, pantryId);
  return pantry
    ? read
        .select(PANTRY_TABLE, 'homeId = ? AND isDefault = 1 AND id != ?', [
          pantry.homeId,
          pantryId,
        ])
        .map(({ id }) => id)
    : [];
};

const fieldRows = entityFieldsMutator(PANTRY_ROW_TABLES);

type MarkDefaultPantryInputs = EntityFieldsInputs & {
  /** The pantries that held the default as the write was made. */
  displaced?: string[];
};

/** A home has one default pantry: the one marked takes it from the others. */
const markDefaultPantryRows: RowMutator<MarkDefaultPantryInputs> = {
  captures: ['displaced'],
  capture: (read, _variables, { given: { entity } }) => ({
    displaced: entity ? displacedDefaults(read, entity.id) : [],
  }),
  apply: (edit, write) => {
    const { entity } = write.inputs;
    if (!entity) return;
    for (const id of displacedDefaults(edit, entity.id)) {
      edit.patch(PANTRY_TABLE, id, { isDefault: false });
    }
    fieldRows.apply(edit, write);
  },
  // Its answer states the pantry it marked, not the ones it displaced.
  commit: (_read, { inputs: { displaced = [] } }) =>
    displaced.map(id => ({
      table: PANTRY_TABLE.name,
      row: { id, isDefault: false },
    })),
};

/** What each local-first pantry write changes in the replica's rows. */
export const PANTRY_ROW_MUTATORS: RowMutatorTable = {
  [operationNameOf(CreatePantryItemDocument)]: createItemRows,
  [operationNameOf(UpdatePantryItemDocument)]: updateItemRows,
  [operationNameOf(UpdatePantryItemQuantityDocument)]: setStockRows,
  [operationNameOf(AdjustPantryItemQuantityDocument)]: setStockRows,
  [operationNameOf(RecordPantryStockCheckDocument)]: stockCheckRows,
  [operationNameOf(DeletePantryItemDocument)]: removeItemRows,
  [operationNameOf(CreatePantryItemUsageDocument)]: drawStockRows,
  [operationNameOf(RestockPantryItemDocument)]: addStockRows,
  [operationNameOf(ConvertExpiredToWasteDocument)]: discardExpiredRows,
  [operationNameOf(OpenPantryItemBatchDocument)]: fieldRows,
  [operationNameOf(WastePantryItemBatchDocument)]: wasteBatchRows,
  [operationNameOf(CorrectPantryItemPackageSizeDocument)]: fieldRows,
  [operationNameOf(CreatePantryDocument)]: createPantryRows,
  [operationNameOf(UpdatePantryDocument)]: fieldRows,
  [operationNameOf(DeletePantryDocument)]: removePantryRows,
  [operationNameOf(MarkPantryAsDefaultDocument)]: markDefaultPantryRows,
};
