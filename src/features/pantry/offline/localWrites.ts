/**
 * What the queue reads of each pantry write, and what each changes in the
 * replica's rows. The server's answer lands its own rows; `commit` adds what
 * it cannot state.
 */
import type { OperationVariables } from '@apollo/client';
import { addDaysToKey } from '#domain/dateKey';
import { daysUntilExpiry, estimateKindOf, hasPassed } from '#domain/expiry';
import type { Money } from '#domain/money';
import { and, eq, ne } from 'drizzle-orm';
import { inputIdOf } from '#apollo/pendingWrites/inputId';
import type { EntityFieldsInputs } from '#replica/entityFieldsMutator';
import type { ConflictRead } from '#apollo/pendingWrites/types';
import type { CaptureContext, LocalInputs } from '#replica/pendingWrite';
import {
  BatchStatus,
  type ExpiryKind,
  ItemCondition,
  type WasteReason,
} from '#graphql/generated/schemaTypes';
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
  type PantryItemBatchRow,
  type PantryItemFields,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import { settleGone } from '#apollo/pendingWrites/rowRemovals';
import { rowsOfPantry, rowsOfStack } from './pantryRowFeed';
import {
  bumpStockFields,
  drawInsideFields,
  heldStockAt,
  heldStockFields,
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
  cachedStackItem,
  completeLocalStack,
} from '#entities/pantryItem/localStackRow';
import {
  addPackage,
  discardExpiredPackages,
  drawPackages,
  ensurePackaged,
  landStack,
  recountPackages,
  repackPackages,
  restatePackages,
  wastePackage,
} from '#entities/pantryItem/packageRows';
import { figureIn, unitRef } from '#entities/unit/unitData';
import { heldStorageLocation } from '#entities/storageLocation/localStorageLocation';
import { soonestDated } from '#entities/pantryItem/domain/packages';
import { isInFreezer } from '#entities/pantryItem/domain/pantryItem';
import { isLowOnStock } from '#entities/pantryItem/domain/stockDisplay';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import { takingDefault } from '#replica/oneDefault';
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

/**
 * Captured with a stock write: whether the rows are only on this phone, which
 * then keeps the stack's packages, and the id a package it makes takes.
 */
type PackageInputs = { ownsRows?: boolean; packageId?: string };

export type CreateItemInputs = { row: LocalPantryItem; now: string };

export type SetStockInputs = PackageInputs & {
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
export type StockCheckInputs = PackageInputs & {
  pantryId: string;
  rows: readonly {
    pantryItemId: string;
    /** What a refusal names the row by. */
    itemName: string;
    held: number | null;
    remainingNetWeight?: number;
    /** The package stock found on this phone goes in (`PackageInputs`). */
    packageId?: string;
    /** A Still good on a date that has come: where it moves, from `today`. */
    stillGood?: { today: string; expiresOn: string; expiryKind: ExpiryKind };
  }[];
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
  pantryId?: string;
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
  /** A batchless stack goes whole; a batched one on the server's recompute. */
  whole: boolean;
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

const CONFLICT_BATCHES =
  'batchesConnection' satisfies keyof PantryItemConflict_PantryItemFragment;

/** The packages in use, as the conflict read states them. */
function batchesStatedIn(row: RowFields) {
  const page = row[CONFLICT_BATCHES];
  const edges: unknown = isRecord(page) ? page.edges : null;
  return Array.isArray(edges)
    ? edges.flatMap((edge: unknown) => {
        const node = isRecord(edge) ? edge.node : null;
        return isRecord(node) && typeof node.id === 'string'
          ? [{ id: node.id, expiresOn: node.expiresOn }]
          : [];
      })
    : [];
}

const pantryRowConflict: ConflictRead<PantryRowInputs> = {
  typename: 'PantryItem',
  query: PantryItemForConflictDocument,
  compared: row => ({ ...row, ...packageDates(batchesStatedIn(row)) }),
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

type DateFields =
  | 'expiresOn'
  | 'expiryKind'
  | 'ifFrozenExpiresOn'
  | 'ifFrozenExpiryKind'
  | 'ifThawedDaysLeft'
  | 'ifThawedExpiryKind'
  | 'wasPastDateWhenFrozen'
  | 'willLoseDateIfFrozen'
  | 'willLoseDateIfThawed';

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
  return id && row && now
    ? {
        stackRow: completeLocalStack(read, context, id, row, now),
        ownsRows: context.ownsRows,
      }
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

/** No stock past its date: what had expired is good again, as the server re-reads it. */
const goodAgain = (stack: PantryItemFields): Partial<PantryItemFields> =>
  stack.condition === ItemCondition.Expired
    ? { condition: ItemCondition.Good }
    : {};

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

type RowDates = Pick<PantryItemRow, DateFields>;

/** Nothing left to say about the freezer: the date holds wherever it is kept. */
const NO_FREEZER_DATE = {
  ifFrozenExpiresOn: null,
  ifFrozenExpiryKind: null,
  willLoseDateIfFrozen: false,
};
const NO_THAWED_DATE = {
  ifThawedDaysLeft: null,
  ifThawedExpiryKind: null,
  willLoseDateIfThawed: false,
  wasPastDateWhenFrozen: false,
};
/** Out of the freezer, only the API says how far a Still good may go. */
const NO_STILL_GOOD = { stillGoodStepDays: null, stillGoodKind: null };

/**
 * A row's dates in the freezer, as the API states them ahead; null where the
 * move leaves its date alone. What it had left is kept for when it thaws.
 */
function datesOnceFrozen(
  row: RowDates,
  today: string | undefined,
): Partial<RowDates> | null {
  const { expiresOn, expiryKind, ifFrozenExpiresOn, ifFrozenExpiryKind } = row;
  if (expiresOn && today && hasPassed(expiresOn, expiryKind, today)) {
    return { wasPastDateWhenFrozen: true };
  }
  if (!ifFrozenExpiresOn && !row.willLoseDateIfFrozen) return null;
  const left = expiresOn && today ? daysUntilExpiry(expiresOn, today) : null;
  return {
    expiresOn: ifFrozenExpiresOn,
    expiryKind: ifFrozenExpiryKind,
    ...NO_FREEZER_DATE,
    ifThawedDaysLeft: left,
    ifThawedExpiryKind: left === null ? null : estimateKindOf(left),
    willLoseDateIfThawed: !expiresOn && !!ifFrozenExpiresOn,
  };
}

/** A package with the date it takes in the freezer. */
function frozenPackage(
  edit: RowEdit,
  batch: PantryItemBatchRow,
  today: string | undefined,
): PantryItemBatchRow {
  const dates = datesOnceFrozen(batch, today);
  if (!dates) return batch;
  edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
    ...dates,
    ...('expiresOn' in dates && { isExpiryManual: false }),
  });
  return { ...batch, ...dates };
}

/** The dates a stack and its packages take in the freezer. */
function frozenRows(
  edit: RowEdit,
  before: PantryItemFields,
  active: readonly PantryItemBatchRow[],
  today: string | undefined,
): void {
  for (const batch of active) frozenPackage(edit, batch, today);
  const dates = datesOnceFrozen(before, today);
  if (!dates) return;
  edit.patch(PANTRY_ITEM_TABLE, before.id, {
    ...dates,
    ...('expiresOn' in dates && {
      ...(before.earliestBatchExpiresOn !== null && {
        earliestBatchExpiresOn: dates.expiresOn,
      }),
      ...goodAgain(before),
    }),
  });
}

/** A row's dates out of the freezer, counted from the day it leaves. */
function datesOnceThawed(
  row: RowDates,
  today: string,
): Partial<RowDates> | null {
  const { ifThawedDaysLeft, ifThawedExpiryKind, willLoseDateIfThawed } = row;
  if (ifThawedDaysLeft !== null) {
    return {
      expiresOn: addDaysToKey(today, ifThawedDaysLeft),
      expiryKind: ifThawedExpiryKind,
    };
  }
  return willLoseDateIfThawed ? { expiresOn: null, expiryKind: null } : null;
}

/** A package with the date it takes out of the freezer. */
function thawedPackage(
  edit: RowEdit,
  batch: PantryItemBatchRow,
  today: string,
): PantryItemBatchRow {
  const dates = datesOnceThawed(batch, today);
  edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
    ...dates,
    ...(dates && { isExpiryManual: false }),
    ...NO_THAWED_DATE,
  });
  return { ...batch, ...dates, ...NO_THAWED_DATE };
}

/** The dates a stack and its packages take out of the freezer. */
function thawedRows(
  edit: RowEdit,
  before: PantryItemFields,
  active: readonly PantryItemBatchRow[],
  today: string,
): void {
  const thawed = active.map(batch => thawedPackage(edit, batch, today));
  const own = datesOnceThawed(before, today);
  const soonest = soonestDated(thawed);
  // The stack's own null says to read its packages.
  const dates =
    active.length > 0
      ? {
          expiresOn: soonest?.expiresOn ?? null,
          expiryKind: soonest?.expiryKind ?? null,
          earliestBatchExpiresOn: soonest?.expiresOn ?? null,
        }
      : own;
  edit.patch(PANTRY_ITEM_TABLE, before.id, {
    ...dates,
    ...NO_THAWED_DATE,
    ...NO_STILL_GOOD,
    ...(dates &&
      (!dates.expiresOn || dates.expiresOn >= today) &&
      goodAgain(before)),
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
    if (datesBefore) {
      edit.patch(PANTRY_ITEM_TABLE, entity.id, datesBefore.stack);
      for (const { id, ...dates } of datesBefore.batches) {
        edit.patch(PANTRY_ITEM_BATCH_TABLE, id, dates);
      }
      return;
    }
    const expiresOn = expiryOf(variables);
    // Moved within the freezer, or never in it, a stack keeps its dates.
    const wasFrozen = isInFreezer(storageOf(before));
    const isFrozen = isInFreezer(storageOf(stack));
    if (expiresOn === undefined && wasFrozen === isFrozen) return;
    const active = edit.select(
      pantryItemBatchRows,
      and(
        eq(pantryItemBatchRows.pantryItemId, entity.id),
        eq(pantryItemBatchRows.status, BatchStatus.Active),
      ),
    );
    if (expiresOn === undefined) {
      if (isFrozen) frozenRows(edit, before, active, today);
      else if (today) thawedRows(edit, before, active, today);
      return;
    }
    const seen = datedBatchesOf(variables);
    const stated = { expiresOn, expiryKind: typedExpiryKind(expiresOn) };
    const dated = active.map(batch => {
      if (seen && !seen.includes(batch.id)) {
        // Added since, it takes only the date the move gives it.
        if (wasFrozen === isFrozen || !today) return batch;
        return isFrozen
          ? frozenPackage(edit, batch, today)
          : thawedPackage(edit, batch, today);
      }
      const dates = { ...stated, ...NO_THAWED_DATE };
      edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
        ...dates,
        isExpiryManual: true,
      });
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
      ...(wasFrozen && !isFrozen && NO_STILL_GOOD),
      wasPastDateWhenFrozen: dated.some(batch => batch.wasPastDateWhenFrozen),
      ...(active.length > 0 && { earliestBatchExpiresOn: now.expiresOn }),
      ...((now.expiresOn === null || (today && now.expiresOn >= today)) &&
        goodAgain(stack)),
    });
  },
};

const setStockRows: RowMutator<SetStockInputs> = {
  capture: capturePackages,
  apply: (
    edit,
    {
      variables,
      inputs: { held, shown, remainingNetWeight, now, ownsRows, packageId },
    },
  ) => {
    const id = stackIdOf(variables);
    const stack = id ? edit.read(PANTRY_ITEM_TABLE, id) : null;
    if (!id || !stack || held === undefined) return;
    if (ownsRows && packageId) {
      recountPackages(edit, id, { held, remainingNetWeight, packageId }, now);
      return;
    }
    edit.patch(PANTRY_ITEM_TABLE, id, {
      updatedAt: now,
      ...heldStockAt(stack, held, stackUnitsIn(edit, stack), {
        shown,
        remainingNetWeight,
      }),
    });
  },
};

/** A batch's package as it was misread: what it truly holds, or divides into. */
export type CorrectPackageInputs = {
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

/** The batches a Still good moves, and the date their stack keeps after. */
function stillGoodRows(
  edit: RowEdit,
  stack: PantryItemFields,
  move: NonNullable<StockCheckInputs['rows'][number]['stillGood']>,
  now: string,
): void {
  const packages = edit
    .select(
      pantryItemBatchRows,
      and(
        eq(pantryItemBatchRows.pantryItemId, stack.id),
        eq(pantryItemBatchRows.status, BatchStatus.Active),
      ),
    )
    .map(batch => {
      if (!batch.expiresOn || batch.expiresOn > move.today) return batch;
      edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
        expiresOn: move.expiresOn,
        isExpiryManual: false,
        expiryKind: move.expiryKind,
        wasPastDateWhenFrozen: false,
      });
      return {
        ...batch,
        expiresOn: move.expiresOn,
        expiryKind: move.expiryKind,
      };
    });
  const dated = soonestDated(packages) ?? move;
  edit.patch(PANTRY_ITEM_TABLE, stack.id, {
    expiresOn: dated.expiresOn,
    expiryKind: dated.expiryKind,
    earliestBatchExpiresOn: dated.expiresOn,
    wasPastDateWhenFrozen: false,
    updatedAt: now,
    ...goodAgain(stack),
  });
}

const stockCheckRows: RowMutator<StockCheckInputs> = {
  capture: (_read, _variables, { given: { rows = [] }, ownsRows }) => ({
    ownsRows,
    ...(ownsRows && {
      rows: rows.map(row => ({ ...row, packageId: generateEntityId() })),
    }),
  }),
  apply: (edit, { inputs: { rows, now, ownsRows } }) => {
    for (const row of rows) {
      const { pantryItemId, held, remainingNetWeight, stillGood } = row;
      const stack = edit.read(PANTRY_ITEM_TABLE, pantryItemId);
      if (!stack) continue;
      if (stillGood) stillGoodRows(edit, stack, stillGood, now);
      if (held === null) continue;
      if (ownsRows && row.packageId) {
        recountPackages(
          edit,
          pantryItemId,
          { held, remainingNetWeight, packageId: row.packageId },
          now,
        );
        continue;
      }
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
  capture: capturePackages,
  apply: (
    edit,
    {
      variables,
      inputs: { delta, stated, usedUnitId, batchId, now, ownsRows },
    },
  ) => {
    const id = stackIdOf(variables);
    const stack = id ? edit.read(PANTRY_ITEM_TABLE, id) : null;
    if (!id || !stack) return;
    const units = stackUnitsIn(edit, stack, stated ? [stated.unitId] : []);
    const inside =
      stated &&
      drawInsideFields(stack, stated.amount, stated.unitId, now, units);
    if (ownsRows) {
      drawPackages(edit, id, { delta, stated, batchId, opens: true }, now);
    } else if (inside) {
      edit.patch(PANTRY_ITEM_TABLE, id, inside);
    } else if (delta !== null) {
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
  apply: (edit, { variables, inputs: { whole, today, now, ownsRows } }) => {
    const id = stackIdOf(variables);
    const stack = id ? edit.read(PANTRY_ITEM_TABLE, id) : null;
    if (id && ownsRows) {
      discardExpiredPackages(edit, id, today, now);
      return;
    }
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

const pantriesOf = (read: RowRead, homeId: string) =>
  read.select(pantryRows, eq(pantryRows.homeId, homeId));

/** The other pantries of `homeId` that hold its default. */
const otherDefaults = (read: RowRead, homeId: string, id: string) =>
  pantriesOf(read, homeId).filter(
    pantry => pantry.isDefault && pantry.id !== id,
  );

const firstByName = <TPantry extends { id: string; name: string }>(
  pantries: readonly TPantry[],
): TPantry | undefined =>
  [...pantries].sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  )[0];

const createPantryRows: RowMutator<CreatePantryInputs> = {
  apply: (edit, { inputs: { pantry } }) => {
    if (edit.read(PANTRY_TABLE, pantry.id)) return;
    // A home's first pantry is its default, stated or not.
    const isFirst = pantriesOf(edit, pantry.homeId).length === 0;
    edit.put(PANTRY_TABLE, {
      id: pantry.id,
      version: NEW_ROW_VERSION,
      homeId: pantry.homeId,
      name: pantry.name,
      description: pantry.description ?? null,
      isDefault: isFirst || (pantry.isDefault ?? false),
    });
  },
};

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
  gone: settleGone(rowsOfStack),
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
  { rows: correctPackageRows },
);
export const createPantryWrite = defineRowWrite(CreatePantryDocument, {
  rows: takingDefault(
    PANTRY_TABLE,
    (read, { pantry }) =>
      pantry?.isDefault ? otherDefaults(read, pantry.homeId, pantry.id) : [],
    createPantryRows,
  ),
});
export const updatePantryWrite = defineRowWrite(UpdatePantryDocument, {
  rows: fieldRows,
});
export const deletePantryWrite = defineRowWrite(DeletePantryDocument, {
  rows: removePantryRows,
  gone: settleGone(rowsOfPantry),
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
