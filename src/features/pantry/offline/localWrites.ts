/**
 * What the queue reads of each pantry write, and what each changes in the
 * replica's rows. The server's answer lands its own rows; `commit` adds what
 * it cannot state.
 */
import type { ApolloCache, OperationVariables } from '@apollo/client';
import { and, eq, ne } from 'drizzle-orm';
import { inputIdOf } from '#apollo/pendingWrites/inputId';
import type { EntityFieldsInputs } from '#replica/entityFieldsMutator';
import type { ConflictRead } from '#apollo/pendingWrites/types';
import {
  BatchStatus,
  ExpiryKind,
  ItemCondition,
} from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';
import { todayKey } from '#utils/dateUtils';
import { PantryItemForConflictDocument } from './pantryItemConflict.generated';
import { typedExpiryKind } from '#entities/pantryItem/restatedStack';
import type { LocalPantryItem } from '#entities/pantryItem/writeLocalPantryItem';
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
  keepRefusedStockCheckRows,
  preparePantryItemCreate,
  retryStockCheckAsItStands,
} from './replayPreparers';
import {
  AdjustPantryItemQuantityDocument,
  ConvertExpiredPantryItemToWasteDocument,
  CorrectPantryItemPackageSizeDocument,
  CreatePantryDocument,
  CreatePantryItemDocument,
  CreatePantryItemUsageDocument,
  DeletePantryDocument,
  DeletePantryItemDocument,
  MarkPantryAsDefaultDocument,
  RestockPantryItemDocument,
  UpdatePantryDocument,
  UpdatePantryItemDocument,
  UpdatePantryItemQuantityDocument,
  WastePantryItemBatchDocument,
} from '#features/pantry/graphql/pantry.generated';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { ChangePantryItemItemDocument } from '#features/pantry/hooks/mutations/useMovePantryItem.generated';
import { ChangePantryItemUnitDocument } from '#features/pantry/hooks/usePantryUnitChange.generated';
import { openPantryItemBatchWrite } from '#entities/pantryItem/pantryItemWrites';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  PANTRY_ROW_TABLES,
  PANTRY_TABLE,
  pantryItemBatchRows,
  pantryItemRows,
  pantryRows,
  type PantryItemFields,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import {
  bumpStockFields,
  drawInsideFields,
  heldStockAt,
  heldStockFields,
  readingOf,
  remainingAt,
  stackUnitsIn,
} from '#entities/pantryItem/stockRows';
import {
  cachedStackItem,
  completeLocalStack,
} from '#entities/pantryItem/localStackRow';
import { figureIn, unitRef } from '#entities/unit/unitData';
import { heldStorageLocation } from '#entities/storageLocation/localStorageLocation';
import { isLowOnStock } from '#entities/pantryItem/domain/stockDisplay';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import { NEW_ROW_VERSION } from '#replica/rowDefaults';
import { columnFieldsOf } from '#replica/rowTables';
import type { RowEdit, RowMutator, RowRead } from '#replica/rowWrites';

/**
 * The stack a write names. Read from its variables, which the queue moves onto
 * the survivor when the server merges a stack.
 */
function stackIdOf(variables: OperationVariables): string | null {
  const input: unknown = variables.input;
  if (!isRecord(input)) return null;
  const id: unknown = input.pantryItemId ?? input.id;
  return typeof id === 'string' ? id : null;
}

/** The batch a batch write names. */
function batchIdOf(variables: OperationVariables): string | null {
  const input: unknown = variables.input;
  return isRecord(input) && typeof input.batchId === 'string'
    ? input.batchId
    : null;
}

export type CreateItemInputs = { row: LocalPantryItem; now: string };

export type SetStockInputs = {
  /** What the stack holds; absent when only the server can convert the figure. */
  held?: number;
  /** How that amount shows, when it was given in a unit the stack shows in. */
  shown?: Parameters<typeof heldStockFields>[3];
  remainingNetWeight?: number;
  now: string;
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

export type WasteBatchInputs = {
  /** The batch's stack, which loses what the batch held. */
  pantryItemId: string;
  /** What the batch held, in the stack's tracking unit. */
  held: number;
  now: string;
};

export type AddStockInputs = StockDeltaInputs & {
  pantryId?: string;
  contents?: Parameters<typeof bumpStockFields>[4];
};

export type DiscardExpiredInputs = {
  /** A batchless stack goes whole; a batched one on the server's recompute. */
  whole: boolean;
  now: string;
};

export type RemoveItemInputs = { pantryId: string };

/**
 * A unit change as the preview the person confirmed figured it: what the stack
 * and its batches show until the server answers. Only the server finds the
 * route, so a change starts from a preview read online.
 */
export type UnitChangeInputs = {
  toUnit: { id: string };
  quantity: number | null;
  heldQuantity: number | null;
  minQuantity: number | null;
  restockQuantity: number | null;
  shown: {
    quantity: number;
    unitId: string;
    fraction: string | null;
  } | null;
  batches: { batchId: string; quantity: number }[];
  willDropNetWeight: boolean;
  willDropPortions: boolean;
};

/** A stack moved onto another catalog item: the item it shows until answered. */
export type RelinkInputs = {
  /** The new item's name, as it was picked. */
  itemName: string;
  item?: PantryItemFields['item'];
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

export type RemovePantryInputs = { homeId?: string | null };

const pantryRowConflict: ConflictRead<EntityFieldsInputs> = {
  typename: 'PantryItem',
  query: PantryItemForConflictDocument,
  // The conflict read states a package size by its figure alone.
  changed: ({ fields: { packageSize, ...fields } }) => ({
    ...fields,
    ...(packageSize !== undefined && {
      packageSize: isRecord(packageSize)
        ? { value: packageSize.value }
        : packageSize,
    }),
  }),
};

/** The date an update sets: undefined when it leaves the date alone. */
function expiryOf(variables: OperationVariables): string | null | undefined {
  const input: unknown = variables.input;
  if (!isRecord(input) || !('expiresOn' in input)) return undefined;
  return typeof input.expiresOn === 'string' ? input.expiresOn : null;
}

type PantryRowInputs = EntityFieldsInputs<PantryItemRow> & {
  /** The day the edit was made: a date not before it has expired nothing. */
  today?: string;
};

// What the same writes change in the replica's rows.
// An answer's rows (the stack, its pantry, a restated batch page) land as the
// server's on their own; the feed's pull after it brings what it leaves out
// (a batch a use drew, a stack the server merged away).

/** A stack's batches, removed with it. */
const removeBatchesOf = (edit: RowEdit, pantryItemId: string) => {
  for (const batch of edit.select(
    pantryItemBatchRows,
    eq(pantryItemBatchRows.pantryItemId, pantryItemId),
  )) {
    edit.remove(PANTRY_ITEM_BATCH_TABLE, batch.id);
  }
};

type CompletedStack = { stackRow?: PantryItemFields };

/** A created stack's row, complete until the server answers. */
function completeStack(
  read: RowRead,
  cache: ApolloCache,
  variables: OperationVariables,
  { row, now }: Partial<CreateItemInputs>,
): CompletedStack {
  const id = stackIdOf(variables);
  return id && row && now
    ? { stackRow: completeLocalStack(read, cache, id, row, now) }
    : {};
}

// A held stack of the new item in the same pantry lends its copy of the item
// and the household's photo; the old item's photo is not the new one's.
const relinkRows: RowMutator<RelinkInputs> = {
  captures: ['item'],
  capture: (_read, variables, { given: { itemName }, cache }) => {
    const input: unknown = variables.input;
    return isRecord(input) &&
      typeof input.itemId === 'string' &&
      itemName !== undefined
      ? { item: cachedStackItem(cache, input.itemId, itemName) }
      : {};
  },
  apply: (edit, { variables, inputs: { item } }) => {
    const id = stackIdOf(variables);
    const stack = id ? edit.read(PANTRY_ITEM_TABLE, id) : null;
    if (!id || !stack || !item) return;
    const [sibling] = edit.select(
      pantryItemRows,
      and(
        eq(pantryItemRows.pantryId, stack.pantryId),
        eq(pantryItemRows.itemId, item.id),
        ne(pantryItemRows.id, id),
      ),
    );
    edit.patch(PANTRY_ITEM_TABLE, id, {
      item: sibling?.item ?? item,
      itemId: item.id,
      itemName: item.name,
      image: sibling?.image ?? null,
    });
  },
};

// Its figures are the old unit's converted, so a stale change lands only where
// the server already holds them; otherwise the person decides.
const unitChangeConflict: ConflictRead<UnitChangeInputs> = {
  typename: 'PantryItem',
  query: PantryItemForConflictDocument,
  changed: ({ toUnit, quantity }) => ({
    trackingUnit: { id: toUnit.id },
    ...(quantity !== null && { quantity: { value: quantity } }),
  }),
};

/** The amount a change shows, under the row's name for its figure. */
const displayAmountOf = ({
  quantity,
  unitId,
  fraction,
}: NonNullable<UnitChangeInputs['shown']>) => ({
  value: quantity,
  fraction,
  unit: unitRef(unitId),
});

const unitChangeRows: RowMutator<UnitChangeInputs> = {
  apply: (edit, { variables, inputs }) => {
    const id = stackIdOf(variables);
    const { toUnit, quantity, shown } = inputs;
    if (!id || quantity === null || !edit.read(PANTRY_ITEM_TABLE, id)) return;
    const held = inputs.heldQuantity ?? quantity;
    const unit = unitRef(toUnit.id);
    const display = shown && displayAmountOf(shown);
    edit.patch(PANTRY_ITEM_TABLE, id, {
      trackingUnit: unit,
      quantity: { __typename: 'Quantity', value: quantity },
      heldQuantity: figureIn(held, unit.id),
      amountLeft: readingOf(held, unit.id),
      minQuantity:
        inputs.minQuantity === null
          ? null
          : figureIn(inputs.minQuantity, unit.id),
      restockQuantity:
        inputs.restockQuantity === null
          ? null
          : figureIn(inputs.restockQuantity, unit.id),
      ...(display && {
        displayAmount: { __typename: 'DisplayAmount', ...display },
      }),
      ...(inputs.willDropNetWeight && { packageSize: null, remaining: null }),
      ...(inputs.willDropPortions && {
        portionUnitId: null,
        portionUnit: null,
        portionsPerTrackingUnit: null,
        remainingPortions: null,
      }),
    });
    for (const batch of inputs.batches) {
      if (edit.read(PANTRY_ITEM_BATCH_TABLE, batch.batchId)) {
        edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.batchId, {
          quantity: { __typename: 'Quantity', value: batch.quantity },
        });
      }
    }
  },
};

const createItemRows: RowMutator<CreateItemInputs & CompletedStack> = {
  captures: ['stackRow'],
  capture: (read, variables, { given, cache }) =>
    completeStack(read, cache, variables, given),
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
    // A picked location shows as its home row holds it.
    const picked = fields.storageLocation;
    const location =
      isRecord(picked) && typeof picked.id === 'string'
        ? heldStorageLocation(edit, picked.id)
        : null;
    if (location) {
      edit.patch(PANTRY_ITEM_TABLE, entity.id, { storageLocation: location });
    }
    const stack = edit.read(PANTRY_ITEM_TABLE, entity.id);
    if (!stack) return;
    // A new minimum moves what reads as low, by the API's one rule.
    edit.patch(PANTRY_ITEM_TABLE, entity.id, {
      isLowStock: isLowOnStock({
        heldQuantity: stack.heldQuantity.value,
        minQuantity: stack.minQuantity?.value ?? null,
      }),
    });
    const expiresOn = expiryOf(variables);
    if (expiresOn === undefined) return;
    const active = edit.select(
      pantryItemBatchRows,
      and(
        eq(pantryItemBatchRows.pantryItemId, entity.id),
        eq(pantryItemBatchRows.status, BatchStatus.Active),
      ),
    );
    for (const batch of active) {
      edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
        expiresOn,
        isExpiryManual: true,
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
    const units = stackUnitsIn(edit, stack);
    const inside =
      remainingNetWeight === undefined
        ? {}
        : { remaining: remainingAt(stack, remainingNetWeight) };
    edit.patch(PANTRY_ITEM_TABLE, id, {
      quantity: { __typename: 'Quantity', value: held },
      ...inside,
      updatedAt: now,
      ...heldStockFields({ ...stack, ...inside }, held, units, shown),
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
    pantryItemBatchRows,
    and(
      eq(pantryItemBatchRows.pantryItemId, stack.id),
      eq(pantryItemBatchRows.status, BatchStatus.Active),
    ),
  )) {
    if (!batch.expiresOn) continue;
    const due = batch.expiresOn <= move.today;
    if (due) {
      edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
        expiresOn: move.expiresOn,
        isExpiryManual: false,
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
        ...heldStockAt(after, held, stackUnitsIn(edit, after), {
          remainingNetWeight,
        }),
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
    const units = stackUnitsIn(edit, stack);
    if (delta !== null) {
      edit.patch(
        PANTRY_ITEM_TABLE,
        id,
        bumpStockFields(stack, delta, now, units),
      );
      const batch = batchId
        ? edit.read(PANTRY_ITEM_BATCH_TABLE, batchId)
        : null;
      if (batch) {
        // As the server draws it: opened, and emptied it is depleted.
        const left = Math.max(0, batch.quantity.value + delta);
        edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
          quantity: { __typename: 'Quantity', value: left },
          ...(left === 0 && { status: BatchStatus.Depleted, depletedAt: now }),
          isOpened: true,
          openedAt: batch.openedAt ?? now,
        });
      }
    } else if (stated) {
      const drawn = drawInsideFields(
        stack,
        stated.amount,
        stated.unitId,
        now,
        units,
      );
      if (drawn) edit.patch(PANTRY_ITEM_TABLE, id, drawn);
    }
    // The unit a use remembers.
    if (usedUnitId) {
      edit.patch(PANTRY_ITEM_TABLE, id, {
        consumeUnit: unitRef(usedUnitId),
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
      quantity: { __typename: 'Quantity', value: 0 },
      depletedAt: now,
    });
    const stack = edit.read(PANTRY_ITEM_TABLE, pantryItemId);
    if (!stack) return;
    edit.patch(PANTRY_ITEM_TABLE, pantryItemId, {
      ...bumpStockFields(stack, -held, now, stackUnitsIn(edit, stack)),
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
      ...(delta !== null &&
        bumpStockFields(
          stack,
          delta,
          now,
          stackUnitsIn(edit, stack),
          contents,
        )),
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
      quantity: { __typename: 'Quantity', value: 0 },
      condition: ItemCondition.Spoiled,
      updatedAt: now,
      ...heldStockFields(stack, 0, stackUnitsIn(edit, stack)),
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
      version: NEW_ROW_VERSION,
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
    for (const stack of edit.select(
      pantryItemRows,
      eq(pantryItemRows.pantryId, id),
    )) {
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
        .select(
          pantryRows,
          and(
            eq(pantryRows.homeId, pantry.homeId),
            eq(pantryRows.isDefault, true),
            ne(pantryRows.id, pantryId),
          ),
        )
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

// Each document this feature sends as a local write: its rows, and how its
// replay is restated and settled.
export const createPantryItemWrite = defineRowWrite(CreatePantryItemDocument, {
  rows: createItemRows,
  prepare: preparePantryItemCreate,
  // Replayed with `shouldForceAdd`, so a stack for the same item and unit that
  // another member added meanwhile absorbs it under its own id.
  mergeReporter: adoptAnsweredStack('id'),
});
export const updatePantryItemWrite = defineRowWrite(UpdatePantryItemDocument, {
  conflict: pantryRowConflict,
  rows: updateItemRows,
  prepare: withCurrentUnits,
  overwritesQuantity: 'whenSet',
});
export const updatePantryItemQuantityWrite = defineRowWrite(
  UpdatePantryItemQuantityDocument,
  {
    // Stated, or the queue reads a type off its input's name:
    // `PantryItemQuantity`, which is no type.
    subject: { key: 'id' },
    rows: setStockRows,
    prepare: withCurrentUnits,
    overwritesQuantity: 'always',
  },
);
export const adjustPantryItemQuantityWrite = defineRowWrite(
  AdjustPantryItemQuantityDocument,
  { rows: setStockRows, overwritesQuantity: 'always' },
);
export const recordPantryStockCheckWrite = defineRowWrite(
  RecordPantryStockCheckDocument,
  {
    subject: { key: 'entries', rowKey: 'pantryItemId' },
    rows: stockCheckRows,
    prepare: retryStockCheckAsItStands,
    refusedRows: keepRefusedStockCheckRows,
  },
);
export const deletePantryItemWrite = defineRowWrite(DeletePantryItemDocument, {
  rows: removeItemRows,
  prepare: asQueued,
});
// A delta queued against a stack the server has since merged into another
// (USM-3) lands on the survivor: deltas move with it, while a set or a
// removal is withdrawn, as for a merged create.
export const createPantryItemUsageWrite = defineRowWrite(
  CreatePantryItemUsageDocument,
  {
    subject: { key: 'pantryItemId' },
    rows: drawStockRows,
    mergeReporter: adoptAnsweredStack('pantryItemId'),
  },
);
export const restockPantryItemWrite = defineRowWrite(
  RestockPantryItemDocument,
  { rows: addStockRows, mergeReporter: adoptAnsweredStack('id') },
);
export const convertExpiredToWasteWrite = defineRowWrite(
  ConvertExpiredPantryItemToWasteDocument,
  { rows: discardExpiredRows, mergeReporter: adoptAnsweredStack('id') },
);
/** A whole batch thrown out: it is wasted, and its stack holds that much less. */
export const wastePantryItemBatchWrite = defineRowWrite(
  WastePantryItemBatchDocument,
  {
    subject: { key: 'batchId' },
    // It moves its stack, so it stays behind that stack's writes.
    orderedBy: ({ inputs: { pantryItemId } }) => pantryItemId,
    rows: wasteBatchRows,
  },
);
export const changePantryItemItemWrite = defineRowWrite(
  ChangePantryItemItemDocument,
  { rows: relinkRows },
);
export const changePantryItemUnitWrite = defineRowWrite(
  ChangePantryItemUnitDocument,
  {
    conflict: unitChangeConflict,
    rows: unitChangeRows,
    overwritesQuantity: 'always',
  },
);
export const correctPantryItemPackageSizeWrite = defineRowWrite(
  CorrectPantryItemPackageSizeDocument,
  { rows: fieldRows },
);
export const createPantryWrite = defineRowWrite(CreatePantryDocument, {
  rows: createPantryRows,
});
export const updatePantryWrite = defineRowWrite(UpdatePantryDocument, {
  rows: fieldRows,
});
export const deletePantryWrite = defineRowWrite(DeletePantryDocument, {
  rows: removePantryRows,
});
export const markPantryAsDefaultWrite = defineRowWrite(
  MarkPantryAsDefaultDocument,
  { rows: markDefaultPantryRows },
);

/** The pantry writes, for the kernel's list. */
export const PANTRY_ROW_WRITES: readonly RegisteredRowWrite[] = [
  createPantryItemWrite,
  updatePantryItemWrite,
  updatePantryItemQuantityWrite,
  adjustPantryItemQuantityWrite,
  recordPantryStockCheckWrite,
  deletePantryItemWrite,
  createPantryItemUsageWrite,
  restockPantryItemWrite,
  convertExpiredToWasteWrite,
  openPantryItemBatchWrite,
  wastePantryItemBatchWrite,
  changePantryItemItemWrite,
  changePantryItemUnitWrite,
  correctPantryItemPackageSizeWrite,
  createPantryWrite,
  updatePantryWrite,
  deletePantryWrite,
  markPantryAsDefaultWrite,
];
