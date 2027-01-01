/**
 * What the queue reads of each pantry write, and what each changes in the
 * replica's rows. The server's answer lands its own rows; `commit` adds what
 * it cannot state.
 */
import type { OperationVariables } from '@apollo/client';
import type { Money } from '#domain/money';
import { and, eq, ne } from 'drizzle-orm';
import { inputIdOf, inputIdsOf } from '#apollo/pendingWrites/inputId';
import type { EntityFieldsInputs } from '#replica/entityFieldsMutator';
import type { ConflictRead } from '#apollo/pendingWrites/types';
import type { CaptureContext, LocalInputs } from '#replica/pendingWrite';
import { BatchStatus, type WasteReason } from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';
import { todayKey } from '#utils/dateUtils';
import { generateEntityId } from '#utils/generateEntityId';
import {
  type PantryItemConflict_PantryItemFragment,
  PantryItemForConflictDocument,
} from './pantryItemConflict.generated';
import type { RowFields } from '#apollo/pendingWrites/conflictRead';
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
import {
  keepElements,
  keptIds,
  rowsAmong,
} from '#apollo/offlineQueue/failedElements';
import {
  adoptAnsweredStack,
  adoptAnsweredStacks,
} from '#entities/pantryItem/answeredStack';
import {
  preparePantryItemCreate,
  retryCountAsItStands,
} from './replayPreparers';
import {
  AdjustPantryItemQuantityDocument,
  BulkCreatePantryItemsDocument,
  BulkDeletePantryItemsDocument,
  ConvertExpiredPantryItemToWasteDocument,
  CorrectPantryItemPackageSizeDocument,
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
import { PantryForConflictDocument } from './pantryConflict.generated';
import { RecordPantryAccuracyDocument } from '../hooks/useRecordPantryAccuracy.generated';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { ChangePantryItemItemDocument } from '#features/pantry/hooks/mutations/useMovePantryItem.generated';
import { ChangePantryItemUnitDocument } from '#features/pantry/hooks/usePantryUnitChange.generated';
import {
  openedAsStated,
  openPantryItemBatchWrite,
} from '#entities/pantryItem/pantryItemWrites';
import {
  createPantryWrite,
  otherDefaults,
  pantriesOf,
} from '#entities/pantryItem/pantryWrites';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  PANTRY_ROW_TABLES,
  PANTRY_TABLE,
  pantryItemBatchRows,
  pantryItemRows,
  type PantryItemBatchRow,
  type PantryItemFields,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import { settleGone } from '#apollo/pendingWrites/rowRemovals';
import { rowsOfPantry, rowsOfStack } from './pantryRowFeed';
import {
  bumpStockFields,
  type heldStockFields,
  readingOf,
  stackUnitsIn,
  storageOf,
} from '#entities/pantryItem/stockRows';
import {
  correctedPortions,
  correctedSize,
  portionedStock,
  resizedStock,
} from '#entities/pantryItem/restatedPackages';
import {
  completeLocalStacks,
  knownStackItem,
} from '#entities/pantryItem/localStackRow';
import { cachedItemNames } from '#entities/item/cachedItemNames';
import { nameAfterMove, type NamedItem } from '#domain/items/itemNames';
import {
  activePackagesOf,
  addPackage,
  type CountedStock,
  countedStockFields,
  discardExpiredPackages,
  drawStock,
  endPackages,
  ensurePackaged,
  landStack,
  landStacks,
  recountPackages,
  repackPackages,
  restatePackages,
  wastePackage,
} from '#entities/pantryItem/packageRows';
import {
  datesOnceMoved,
  datesOnceVouched,
  freezerDateBeside,
  goodAgain,
  NO_STILL_GOOD,
  NO_THAWED_DATE,
  packageOnceMoved,
  showMovedDates,
  type DateFields,
  type VouchedMove,
} from '#entities/pantryItem/storageMoves';
import { figureIn, unitRef } from '#entities/unit/unitData';
import { heldStorageLocation } from '#entities/storageLocation/localStorageLocation';
import {
  type CountedPackages,
  soonestDated,
} from '#entities/pantryItem/domain/packages';
import { isInFreezer } from '#entities/pantryItem/domain/pantryItem';
import type { FoundStock } from '#entities/pantryItem/domain/stockCount';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import { takingDefault } from '#replica/oneDefault';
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

/**
 * Captured with a stock write: whether the rows are only on this phone, which
 * then keeps the stack's packages, and the id a package it makes takes.
 */
type PackageInputs = { ownsRows?: boolean; packageId?: string };

export type CreateItemInputs = { row: LocalPantryItem; now: string };

export type CreateItemsInputs = {
  rows: (LocalPantryItem & { id: string })[];
  now: string;
};

/** What a count states, as its rows keep it. */
export type CountInputs = {
  /**
   * What the stack holds, absolute; absent or null where an answer moves
   * nothing, or only the server can convert the figure.
   */
  readonly held?: number | null;
  /** What its packages were found to hold together, in their size's unit. */
  readonly remainingNetWeight?: number;
  /** Counted package by package, over both. */
  readonly packages?: CountedPackages;
  /** Where what is beyond the record goes. */
  readonly found?: FoundStock;
};

export type SetStockInputs = PackageInputs &
  CountInputs & {
    /** How that amount shows, when it was given in a unit the stack shows in. */
    shown?: Parameters<typeof heldStockFields>[3];
    now: string;
  };

/** A stock check's rows, each stack as it was found. */
export type StockCheckInputs = PackageInputs & {
  pantryId: string;
  rows: readonly (CountInputs & {
    pantryItemId: string;
    /** What a refusal names the row by. */
    itemName: string;
    /** The package stock found on this phone goes in (`PackageInputs`). */
    packageId?: string;
    /** A Still good on a date that has come. */
    stillGood?: VouchedMove;
    /** It was frozen: how it is kept once the rest of the answer stands. */
    frozen?: { today: string; fields: Partial<PantryItemFields> };
  })[];
  now: string;
};

type StockDeltaInputs = PackageInputs & {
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

export type WasteBatchInputs = PackageInputs & {
  /** The batch's stack, which loses what the batch held. */
  pantryItemId: string;
  /** What the batch held, in the stack's tracking unit. */
  held: number;
  reason: WasteReason;
  now: string;
};

export type AddStockInputs = StockDeltaInputs & {
  contents?: Parameters<typeof bumpStockFields>[4];
  /** What the restock states of the package it makes. */
  bought?: {
    paid: Money | null;
    expiresOn: string | null;
    store: { id: string; name: string } | null;
    notes: string | null;
  };
};

export type DiscardExpiredInputs = PackageInputs & {
  /** The day the person saw, which a date before has passed. */
  today: string;
  now: string;
};

export type RemoveItemInputs = { pantryId: string };

/**
 * A unit change as the preview the person confirmed figured it: what the stack
 * and its batches show until the server answers. Only the server finds the
 * route, so a change starts from a preview read online.
 */
export type UnitChangeInputs = PackageInputs & {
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

/** A stack moved onto another catalog item: what it shows until answered. */
export type RelinkInputs = {
  /** The new item's name, as it was picked. */
  itemName: string;
  item?: PantryItemFields['item'];
  /** The old item's names in other languages, and the new one's. */
  displayNames?: Record<'from' | 'to', NamedItem['displayNames']>;
};

export type RemovePantryInputs = {
  homeId?: string | null;
  /** The rows are only on this phone, so the next default is its to choose. */
  ownsRows?: boolean;
};

/** The name a package's date is compared under, beside its stack's fields. */
const packageDateName = (batchId: string) => `expiresOn:${batchId}`;

const packageDates = (
  batches: readonly { id: string; expiresOn: unknown }[],
): RowFields =>
  Object.fromEntries(
    batches.map(({ id, expiresOn }) => [packageDateName(id), expiresOn]),
  );

/** The packages in use, as the conflict read states them. */
const batchesStatedIn = ({
  batchesConnection,
}: PantryItemConflict_PantryItemFragment) =>
  batchesConnection.edges.map(({ node }) => node);

const pantryRowConflict: ConflictRead<PantryRowInputs> = {
  typename: 'PantryItem',
  query: PantryItemForConflictDocument,
  compared: (row: PantryItemConflict_PantryItemFragment) => ({
    ...row,
    ...packageDates(batchesStatedIn(row)),
  }),
  changed: (
    { fields: { packageSize, expiresOn, ...fields }, datedPackages = [] },
    row,
  ) => {
    // The server skips a named package that is out of use. The stack's own date
    // says nothing of these: one added since may be the soonest.
    const inUse = datedPackages.filter(id => packageDateName(id) in row);
    return {
      ...fields,
      ...(expiresOn !== undefined &&
        (inUse.length > 0
          ? packageDates(inUse.map(id => ({ id, expiresOn })))
          : { expiresOn })),
      // The conflict read states a package size by its figure alone.
      ...(packageSize !== undefined && {
        packageSize: isRecord(packageSize)
          ? { value: packageSize.value }
          : packageSize,
      }),
    };
  },
};

/** The date an update sets: undefined when it leaves the date alone. */
function expiryOf(variables: OperationVariables): string | null | undefined {
  const input: unknown = variables.input;
  if (!isRecord(input) || !('expiresOn' in input)) return undefined;
  return typeof input.expiresOn === 'string' ? input.expiresOn : null;
}

/** The batches a date edit names; null when it dates every active one. */
function datedBatchesOf(
  variables: OperationVariables,
): readonly string[] | null {
  const input: unknown = variables.input;
  return isRecord(input) && Array.isArray(input.expiresOnBatchIds)
    ? input.expiresOnBatchIds.filter(
        (id: unknown): id is string => typeof id === 'string',
      )
    : null;
}

type PantryRowEdits = EntityFieldsInputs<PantryItemRow>['fields'];

/** A stack's dates and its packages', as they were before a freeze. */
export type DatesBeforeFreeze = {
  stack: Pick<PantryItemRow, DateFields | 'earliestBatchExpiresOn'>;
  batches: Pick<PantryItemBatchRow, DateFields | 'id' | 'isExpiryManual'>[];
};

type PantryRowInputs = EntityFieldsInputs<PantryItemRow> &
  PackageInputs & {
    /** Undoing a freeze puts these back, as the API does. */
    datesBefore?: DatesBeforeFreeze;
    /** The day the edit was made: a date not before it has expired nothing. */
    today?: string;
    /** The packages a date edit names, whose dates `baseline` holds. */
    datedPackages?: readonly string[];
  };

// What the same writes change in the replica's rows.
// An answer's rows (the stack, its batches, its pantry) land as the server's on
// their own. The feed pulls nothing for this device's own write, so what an
// answer leaves out stays as it was: each states every batch its stack holds.

/** A stack's batches, removed with it. */
const removeBatchesOf = (edit: RowEdit, pantryItemId: string) => {
  for (const batch of edit.select(
    pantryItemBatchRows,
    eq(pantryItemBatchRows.pantryItemId, pantryItemId),
  )) {
    edit.remove(PANTRY_ITEM_BATCH_TABLE, batch.id);
  }
};

/** Captures what a write needs to keep the packages of a stack this phone owns. */
const capturePackages = <TInputs extends LocalInputs>(
  _read: RowRead,
  _variables: OperationVariables,
  { ownsRows }: CaptureContext<TInputs>,
): PackageInputs => ({
  ownsRows,
  ...(ownsRows && { packageId: generateEntityId() }),
});

type CompletedStack = { stackRow?: PantryItemFields; ownsRows?: boolean };

/** A created stack's row, complete until the server answers. */
function completeStack(
  read: RowRead,
  variables: OperationVariables,
  context: CaptureContext<CreateItemInputs>,
): CompletedStack {
  const { row, now } = context.given;
  const id = stackIdOf(variables);
  if (!id || !row || !now) return {};
  const [stackRow] = completeLocalStacks(read, context, [{ id, row }], now);
  return { stackRow, ownsRows: context.ownsRows };
}

// A held stack of the new item in the same pantry lends its copy of the item
// and the household's photo; the old item's photo is not the new one's.
const relinkRows: RowMutator<RelinkInputs> = {
  captures: ['item'],
  capture: (read, variables, { given: { itemName }, cache }) => {
    const input: unknown = variables.input;
    if (
      !isRecord(input) ||
      typeof input.itemId !== 'string' ||
      itemName === undefined
    ) {
      return {};
    }
    const picked = cachedItemNames(cache, { id: input.itemId, name: itemName });
    const item = knownStackItem(read, cache, input.itemId, picked.name);
    const id = stackIdOf(variables);
    const stack = id ? read.read(PANTRY_ITEM_TABLE, id) : null;
    return {
      item,
      ...(stack && {
        displayNames: {
          from: cachedItemNames(cache, stack.item).displayNames,
          to: picked.displayNames,
        },
      }),
    };
  },
  apply: (edit, { variables, inputs: { item, displayNames } }) => {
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
      itemName: nameAfterMove(
        stack.itemName,
        { name: stack.item.name, displayNames: displayNames?.from ?? [] },
        { name: item.name, displayNames: displayNames?.to ?? [] },
      ),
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
  capture: capturePackages,
  apply: (edit, { variables, inputs }) => {
    const id = stackIdOf(variables);
    const { toUnit, quantity, shown, ownsRows } = inputs;
    const before = id ? edit.read(PANTRY_ITEM_TABLE, id) : null;
    if (!id || quantity === null || !before) return;
    if (ownsRows) ensurePackaged(edit, id, before.updatedAt);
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
        // Read in another unit than it is kept in, as pieces are in dozens.
        displayUnit: display.unit.id === unit.id ? null : display.unit,
      }),
      ...(inputs.willDropNetWeight && { packageSize: null, remaining: null }),
      ...(inputs.willDropPortions && {
        portionUnitId: null,
        portionUnit: null,
        portionsPerTrackingUnit: null,
        remainingPortions: null,
      }),
    });
    if (ownsRows) {
      const was = before.heldQuantity.value;
      if (unit.id !== before.trackingUnit.id && was > 0) {
        restatePackages(edit, id, {
          held: new Map(
            inputs.batches.map(batch => [batch.batchId, batch.quantity]),
          ),
          factor: held / was,
          now: before.updatedAt,
        });
      }
      return;
    }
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
  capture: (read, variables, context) =>
    completeStack(read, variables, context),
  apply: (edit, { inputs: { stackRow, ownsRows } }) => {
    if (stackRow) landStack(edit, stackRow, { ownsRows });
  },
};

const createItemsRows: RowMutator<
  CreateItemsInputs & { stackRows?: PantryItemFields[]; ownsRows?: boolean }
> = {
  captures: ['stackRows'],
  capture: (read, _variables, context) => {
    const { rows = [], now } = context.given;
    return {
      ownsRows: context.ownsRows,
      stackRows: now
        ? completeLocalStacks(
            read,
            context,
            rows.map(({ id, ...row }) => ({ id, row })),
            now,
          )
        : [],
    };
  },
  apply: (edit, { inputs: { stackRows = [], ownsRows } }) =>
    landStacks(edit, stackRows, { ownsRows }),
};

/** A figure and the unit it is in, as an edit states them. */
const sizeIn = (stated: unknown) =>
  isRecord(stated) &&
  typeof stated.value === 'number' &&
  typeof stated.unitId === 'string'
    ? { value: stated.value, unitId: stated.unitId }
    : null;

/** What an edit of a stack's package or its portions does to what it holds. */
function repackedFields(
  edit: RowEdit,
  stack: PantryItemFields,
  { packageSize, portionUnitId, portionsPerTrackingUnit }: PantryRowEdits,
): Partial<PantryItemFields> {
  const size = sizeIn(packageSize);
  const units = stackUnitsIn(edit, stack, size ? [size.unitId] : []);
  if (packageSize !== undefined) return resizedStock(stack, size, units) ?? {};
  return typeof portionUnitId === 'string' &&
    typeof portionsPerTrackingUnit === 'number'
    ? portionedStock(
        stack,
        { value: portionsPerTrackingUnit, unitId: portionUnitId },
        units,
      )
    : {};
}

/** The same edit on the packages of a stack this phone owns. */
function repackOwned(
  edit: RowEdit,
  before: PantryItemFields,
  { packageSize, portionUnitId, portionsPerTrackingUnit }: PantryRowEdits,
): void {
  const size = sizeIn(packageSize);
  if (
    size &&
    !resizedStock(before, size, stackUnitsIn(edit, before, [size.unitId]))
  )
    return;
  if (packageSize === undefined && typeof portionUnitId !== 'string') return;
  repackPackages(
    edit,
    before.id,
    {
      ...(packageSize !== undefined && { size }),
      ...(typeof portionsPerTrackingUnit === 'number' && {
        portions: portionsPerTrackingUnit,
      }),
    },
    before.updatedAt,
  );
}

/** A picked location as its home row holds it; null for one the device lacks. */
function locationHeld(
  read: RowRead,
  picked: unknown,
): Pick<PantryItemFields, 'storageLocation'> | null {
  const location =
    isRecord(picked) && typeof picked.id === 'string'
      ? heldStorageLocation(read, picked.id)
      : null;
  return location && { storageLocation: location };
}

/** Shows the dates a stack takes where it went into or out of the freezer since `before`. */
function showMove(
  edit: RowEdit,
  before: PantryItemFields,
  today: string | undefined,
): void {
  const { id } = before;
  const stack = edit.read(PANTRY_ITEM_TABLE, id);
  if (!stack) return;
  const active = activePackagesOf(edit, id);
  const moved = datesOnceMoved(before, stack, active, today);
  if (moved) showMovedDates(edit, id, moved);
}

/**
 * Shows a freeze undone: the dates it moved are put back as they were. A package
 * the freeze was not read with, as one bought in the same check, takes only the
 * dates leaving the freezer gives it, and the stack its date where it is sooner.
 */
function showFreezeUndone(
  edit: RowEdit,
  before: PantryItemFields,
  { stack: dates, batches }: DatesBeforeFreeze,
  today: string | undefined,
): void {
  const { id } = before;
  const read = new Set(batches.map(batch => batch.id));
  const addedSince = () =>
    activePackagesOf(edit, id).filter(batch => !read.has(batch.id));
  const stack = edit.read(PANTRY_ITEM_TABLE, id);
  const moved = stack && datesOnceMoved(before, stack, addedSince(), today);
  for (const { id: packageId, dates: own } of moved?.packages ?? []) {
    edit.patch(PANTRY_ITEM_BATCH_TABLE, packageId, own);
  }
  for (const { id: packageId, ...own } of batches) {
    edit.patch(PANTRY_ITEM_BATCH_TABLE, packageId, own);
  }
  const soonest = soonestDated([dates, ...addedSince()]);
  edit.patch(PANTRY_ITEM_TABLE, id, {
    ...dates,
    ...(soonest &&
      soonest !== dates && {
        expiresOn: soonest.expiresOn,
        expiryKind: soonest.expiryKind,
        earliestBatchExpiresOn: soonest.expiresOn,
      }),
  });
}

// A date edit moves the date of the batches it names, else of every active one,
// with the stack's, and the answer restates the batches.
const updateItemRows: RowMutator<PantryRowInputs> = {
  // What the person saw: a stale edit is compared with it (`conflictOutcome`).
  capture: (read, variables, { ownsRows }) => {
    const id = stackIdOf(variables);
    const stack = id ? read.read(PANTRY_ITEM_TABLE, id) : null;
    const dated = (datedBatchesOf(variables) ?? []).flatMap(
      batchId => read.read(PANTRY_ITEM_BATCH_TABLE, batchId) ?? [],
    );
    return {
      today: todayKey(),
      ownsRows,
      ...(stack && { baseline: { ...stack, ...packageDates(dated) } }),
      ...(dated.length > 0 && { datedPackages: dated.map(batch => batch.id) }),
    };
  },
  apply: (
    edit,
    { variables, inputs: { entity, fields, today, ownsRows, datesBefore } },
  ) => {
    const before = entity && edit.read(PANTRY_ITEM_TABLE, entity.id);
    if (!entity || !before) return;
    if (ownsRows) ensurePackaged(edit, entity.id, before.updatedAt);
    // The size goes in through `repackedFields`, with what the stack holds.
    const { packageSize: _size, ...plain } = fields;
    edit.patch(PANTRY_ITEM_TABLE, entity.id, {
      ...columnFieldsOf(PANTRY_ITEM_TABLE, plain),
      ...repackedFields(edit, before, fields),
    });
    if (ownsRows) repackOwned(edit, before, fields);
    const location = locationHeld(edit, fields.storageLocation);
    if (location) edit.patch(PANTRY_ITEM_TABLE, entity.id, location);
    const stack = edit.read(PANTRY_ITEM_TABLE, entity.id);
    if (!stack) return;
    if (datesBefore) {
      showFreezeUndone(edit, before, datesBefore, today);
      return;
    }
    const expiresOn = expiryOf(variables);
    if (expiresOn === undefined) {
      showMove(edit, before, today);
      return;
    }
    const active = activePackagesOf(edit, entity.id);
    const wasFrozen = isInFreezer(storageOf(before));
    const isFrozen = isInFreezer(storageOf(stack));
    const seen = datedBatchesOf(variables);
    const stated = { expiresOn, expiryKind: typedExpiryKind(expiresOn) };
    const dated = active.map(batch => {
      const isSeen = !seen || seen.includes(batch.id);
      // Added since, it takes only the date the move gives it.
      if (!isSeen && (wasFrozen === isFrozen || !today)) return batch;
      const dates = isSeen
        ? {
            ...stated,
            ...NO_THAWED_DATE,
            ...freezerDateBeside(batch, expiresOn, isFrozen),
            isExpiryManual: true,
          }
        : packageOnceMoved(batch, isFrozen, today);
      edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, dates);
      return { ...batch, ...dates };
    });
    // A package added since may be the soonest, or frozen past its date.
    const soonest = soonestDated(dated);
    const now = soonest
      ? { expiresOn: soonest.expiresOn, expiryKind: soonest.expiryKind }
      : stated;
    edit.patch(PANTRY_ITEM_TABLE, entity.id, {
      ...now,
      ...NO_THAWED_DATE,
      ...freezerDateBeside(stack, now.expiresOn, isFrozen),
      ...(wasFrozen && !isFrozen && NO_STILL_GOOD),
      wasPastDateWhenFrozen: dated.some(batch => batch.wasPastDateWhenFrozen),
      ...(active.length > 0 && { earliestBatchExpiresOn: now.expiresOn }),
      ...((now.expiresOn === null || (today && now.expiresOn >= today)) &&
        goodAgain(stack)),
    });
  },
};

/** What a count moves a stack to; null where it moves nothing on the device. */
const countedIn = ({
  packages,
  held,
  remainingNetWeight,
  found,
}: CountInputs): CountedStock | null =>
  packages
    ? { packages, found }
    : typeof held === 'number'
    ? { held, remainingNetWeight, found }
    : null;

/** Sets a stack to what a count found of it. */
function recountRows(
  edit: RowEdit,
  id: string,
  count: CountInputs,
  {
    shown,
    now,
    ownsRows,
    packageId,
  }: Pick<SetStockInputs, 'shown' | 'now' | 'ownsRows' | 'packageId'>,
): void {
  const stack = edit.read(PANTRY_ITEM_TABLE, id);
  const counted = countedIn(count);
  if (!stack || !counted) return;
  if (ownsRows && packageId) {
    recountPackages(edit, id, { ...counted, packageId }, now);
    return;
  }
  edit.patch(
    PANTRY_ITEM_TABLE,
    id,
    countedStockFields(edit, stack, counted, now, shown),
  );
  endPackages(edit, id, now);
}

const setStockRows: RowMutator<SetStockInputs> = {
  capture: capturePackages,
  apply: (edit, { variables, inputs }) => {
    const id = stackIdOf(variables);
    if (id) recountRows(edit, id, inputs, inputs);
  },
};

/** A batch's package as it was misread: what it truly holds, or divides into. */
export type CorrectPackageInputs = {
  /** The batch's stack, whose version the correction states. */
  pantryItemId: string;
  size?: { value: number; unitId: string };
  portions?: number;
};

const correctPackageRows: RowMutator<CorrectPackageInputs & PackageInputs> = {
  capture: capturePackages,
  apply: (edit, { variables, inputs: { size, portions, ownsRows } }) => {
    const batchId = batchIdOf(variables);
    const batch = batchId ? edit.read(PANTRY_ITEM_BATCH_TABLE, batchId) : null;
    const stack = batch && edit.read(PANTRY_ITEM_TABLE, batch.pantryItemId);
    if (!stack) return;
    const units = stackUnitsIn(edit, stack, size ? [size.unitId] : []);
    const corrected = size
      ? correctedSize(stack, batch, size, units)
      : portions === undefined
      ? null
      : correctedPortions(stack, batch, portions, units);
    if (!corrected) return;
    edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, corrected.batch);
    edit.patch(PANTRY_ITEM_TABLE, stack.id, corrected.stack);
    // The stack is read off its packages, the corrected one among them.
    if (ownsRows) repackPackages(edit, stack.id, {}, stack.updatedAt);
  },
};

/** Shows a stack kept as `fields` say, in the freezer or out of it. */
function keepRows(
  edit: RowEdit,
  id: string,
  { today, fields }: NonNullable<StockCheckInputs['rows'][number]['frozen']>,
  ownsRows: boolean | undefined,
): void {
  const before = edit.read(PANTRY_ITEM_TABLE, id);
  if (!before) return;
  if (ownsRows) ensurePackaged(edit, id, before.updatedAt);
  edit.patch(PANTRY_ITEM_TABLE, id, {
    ...columnFieldsOf(PANTRY_ITEM_TABLE, fields),
    ...locationHeld(edit, fields.storageLocation),
  });
  showMove(edit, before, today);
}

const stockCheckRows: RowMutator<StockCheckInputs> = {
  capture: (_read, _variables, { given: { rows = [] }, ownsRows }) => ({
    ownsRows,
    ...(ownsRows && {
      rows: rows.map(row => ({ ...row, packageId: generateEntityId() })),
    }),
  }),
  apply: (edit, { inputs: { rows, now, ownsRows } }) => {
    // The order the server applies one answer in: its date, its count, its move.
    for (const row of rows) {
      const { pantryItemId: id, stillGood, packageId, frozen } = row;
      const stack = edit.read(PANTRY_ITEM_TABLE, id);
      if (!stack) continue;
      if (stillGood) {
        const active = activePackagesOf(edit, id);
        showMovedDates(edit, id, datesOnceVouched(stack, active, stillGood));
      }
      recountRows(edit, id, row, { now, ownsRows, packageId });
      if (frozen) keepRows(edit, id, frozen, ownsRows);
    }
  },
};

const drawStockRows: RowMutator<DrawStockInputs> = {
  capture: capturePackages,
  apply: (
    edit,
    {
      variables,
      inputs: { delta, stated, usedUnitId, batchId, now, ownsRows, packageId },
    },
  ) => {
    const id = stackIdOf(variables);
    if (!id || !edit.read(PANTRY_ITEM_TABLE, id)) return;
    const { today, sealedId } = openedAsStated(variables);
    const opens = { today, sealedId: sealedId ?? packageId ?? null };
    drawStock(edit, id, { delta, stated, batchId, opens }, { now, ownsRows });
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
  capture: capturePackages,
  apply: (
    edit,
    { variables, inputs: { pantryItemId, held, reason, now, ownsRows } },
  ) => {
    const batchId = batchIdOf(variables);
    if (!batchId || !edit.read(PANTRY_ITEM_BATCH_TABLE, batchId)) return;
    if (ownsRows) {
      wastePackage(edit, pantryItemId, batchId, reason, now);
      return;
    }
    drawStock(
      edit,
      pantryItemId,
      { delta: -held, batchId, opens: null },
      { now, ownsRows },
    );
    edit.patch(PANTRY_ITEM_BATCH_TABLE, batchId, {
      status: BatchStatus.Wasted,
      quantity: { __typename: 'Quantity', value: 0 },
      depletedAt: now,
    });
  },
};

/** A restock: the stock moves with what its packages hold, and it is a batch of its own. */
const addStockRows: RowMutator<AddStockInputs> = {
  capture: capturePackages,
  apply: (
    edit,
    {
      variables,
      inputs: { delta, now, contents, bought, ownsRows, packageId },
    },
  ) => {
    const id = stackIdOf(variables);
    const stack = id ? edit.read(PANTRY_ITEM_TABLE, id) : null;
    if (!id || !stack) return;
    if (ownsRows && packageId) {
      const { size, portions } = contents ?? {};
      addPackage(
        edit,
        id,
        {
          id: packageId,
          held: delta ?? 0,
          size: size
            ? { value: size.netWeight, unitId: size.netWeightUnitId }
            : undefined,
          portions,
          paid: bought?.paid,
          expiresOn: bought?.expiresOn,
          store: bought?.store && { __typename: 'Store', ...bought.store },
          notes: bought?.notes,
        },
        now,
      );
      return;
    }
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
  capture: capturePackages,
  apply: (edit, { variables, inputs: { today, now, ownsRows } }) => {
    const id = stackIdOf(variables);
    if (id) discardExpiredPackages(edit, id, today, { now, ownsRows });
  },
};

const removeItemRows: RowMutator<RemoveItemInputs> = {
  apply: (edit, { variables }) => {
    for (const id of inputIdsOf(variables)) {
      removeBatchesOf(edit, id);
      edit.remove(PANTRY_ITEM_TABLE, id);
    }
  },
  removes: ({ variables }) =>
    inputIdsOf(variables).map(id => ({ table: PANTRY_ITEM_TABLE.name, id })),
};

const firstByName = <TPantry extends { id: string; name: string }>(
  pantries: readonly TPantry[],
): TPantry | undefined =>
  [...pantries].sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  )[0];

const removePantryRows: RowMutator<RemovePantryInputs> = {
  capture: (_read, _variables, { ownsRows }) => ({ ownsRows }),
  apply: (edit, { variables, inputs: { ownsRows } }) => {
    const id = inputIdOf(variables);
    if (!id) return;
    const removed = edit.read(PANTRY_TABLE, id);
    for (const stack of edit.select(
      pantryItemRows,
      eq(pantryItemRows.pantryId, id),
    )) {
      removeBatchesOf(edit, stack.id);
      edit.remove(PANTRY_ITEM_TABLE, stack.id);
    }
    edit.remove(PANTRY_TABLE, id);
    // With a server the next default is its to choose, and its feed's to state.
    if (!ownsRows || !removed?.isDefault) return;
    const next = firstByName(pantriesOf(edit, removed.homeId));
    if (next) edit.patch(PANTRY_TABLE, next.id, { isDefault: true });
  },
  removes: ({ variables }) => {
    const id = inputIdOf(variables);
    return id ? [{ table: PANTRY_TABLE.name, id }] : [];
  },
};

const fieldRows = entityFieldsMutator(PANTRY_ROW_TABLES);

/** A change of a pantry's settings, compared with the pantry as the server holds it. */
const pantryConflict: ConflictRead<EntityFieldsInputs> = {
  typename: 'Pantry',
  query: PantryForConflictDocument,
  changed: ({ fields }) => fields,
};

/** The pantry marked takes the default from its home's others. */
const markDefaultPantryRows = takingDefault(
  PANTRY_TABLE,
  (read, { entity }) => {
    const pantry = entity && read.read(PANTRY_TABLE, entity.id);
    return pantry ? otherDefaults(read, pantry.homeId, pantry.id) : [];
  },
  fieldRows,
);

// Each document this feature sends as a local write: its rows, and how its
// replay is restated and settled.
export const createPantryItemWrite = defineRowWrite(CreatePantryItemDocument, {
  rows: createItemRows,
  prepare: preparePantryItemCreate,
  // Replayed with `shouldForceAdd`, so a stack for the same item and unit that
  // another member added meanwhile absorbs it under its own id.
  mergeReporter: adoptAnsweredStack('id'),
});
export const bulkCreatePantryItemsWrite = defineRowWrite(
  BulkCreatePantryItemsDocument,
  {
    subject: { key: 'items', mints: true },
    rows: createItemsRows,
    prepare: withCurrentUnits,
    mergeReporter: adoptAnsweredStacks,
    refusedRows: keepElements('items', (inputs, { kept }) => {
      const ids = keptIds(kept, 'id');
      return {
        ...inputs,
        rows: rowsAmong(inputs.rows, ids),
        stackRows: rowsAmong(inputs.stackRows, ids),
      };
    }),
  },
);
export const updatePantryItemWrite = defineRowWrite(UpdatePantryItemDocument, {
  conflict: pantryRowConflict,
  rows: updateItemRows,
  prepare: withCurrentUnits,
  overwritesQuantity: 'whenSet',
});
// No screen sends it: registered so one that waited in the queue still lands.
const updatePantryItemQuantityWrite = defineRowWrite(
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
  {
    rows: setStockRows,
    prepare: retryCountAsItStands,
    overwritesQuantity: 'always',
  },
);
export const recordPantryStockCheckWrite = defineRowWrite(
  RecordPantryStockCheckDocument,
  {
    subject: { key: 'entries', rowKey: 'pantryItemId' },
    rows: stockCheckRows,
    prepare: retryCountAsItStands,
    refusedRows: keepElements('entries', (inputs, { kept }) => ({
      ...inputs,
      rows: rowsAmong(
        inputs.rows,
        keptIds(kept, 'pantryItemId'),
        'pantryItemId',
      ),
    })),
  },
);
export const deletePantryItemWrite = defineRowWrite(DeletePantryItemDocument, {
  rows: removeItemRows,
  prepare: asQueued,
  gone: settleGone(rowsOfStack),
});
export const bulkDeletePantryItemsWrite = defineRowWrite(
  BulkDeletePantryItemsDocument,
  {
    subject: { key: 'ids', deletes: true },
    rows: removeItemRows,
    refusedRows: keepElements('ids', inputs => inputs),
  },
);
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
  {
    subject: { key: 'batchId', versionOf: 'orderedBy' },
    orderedBy: ({ inputs: { pantryItemId } }) => pantryItemId,
    rows: correctPackageRows,
  },
);
/**
 * An answer the server only counts: it changes no row, and one about a home
 * since gone is moot.
 */
export const recordPantryAccuracyWrite = defineRowWrite(
  RecordPantryAccuracyDocument,
  { rows: { apply: () => undefined }, gone: () => undefined },
);
export const updatePantryWrite = defineRowWrite(UpdatePantryDocument, {
  conflict: pantryConflict,
  rows: fieldRows,
});
export const deletePantryWrite = defineRowWrite(DeletePantryDocument, {
  rows: removePantryRows,
  gone: settleGone(rowsOfPantry),
});
export const markPantryAsDefaultWrite = defineRowWrite(
  MarkPantryAsDefaultDocument,
  { conflict: pantryConflict, rows: markDefaultPantryRows },
);

/** The pantry writes, for the kernel's list. */
export const PANTRY_ROW_WRITES: readonly RegisteredRowWrite[] = [
  createPantryItemWrite,
  bulkCreatePantryItemsWrite,
  updatePantryItemWrite,
  updatePantryItemQuantityWrite,
  adjustPantryItemQuantityWrite,
  recordPantryStockCheckWrite,
  recordPantryAccuracyWrite,
  deletePantryItemWrite,
  bulkDeletePantryItemsWrite,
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
