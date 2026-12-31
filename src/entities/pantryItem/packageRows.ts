/**
 * A stack's packages where the rows are only on this phone: each change lands
 * on them first, and the stack is then written from what they hold, as the
 * server does for an account (`domain/packages.ts` has the rules).
 */
import { and, eq, inArray } from 'drizzle-orm';
import { dateOnceOpened, isDiscardedOn } from '#domain/expiry';
import type { Money } from '#domain/money';
import { sameFood } from '#domain/sameFood';
import { moneyOf } from '#entities/currency/moneyData';
import {
  AMOUNT_SCALE,
  decimalOf,
  RATE_SCALE,
} from '#entities/currency/moneyInput';
import { quantityIn } from '#entities/unit/domain/conversion';
import { figureIn, type UnitIndex, unitsReadIn } from '#entities/unit/unitData';
import {
  BatchStatus,
  ItemCondition,
  UnitType,
  WasteReason,
} from '#graphql/generated/schemaTypes';
import { NEW_ROW_VERSION } from '#replica/rowDefaults';
import type { RowEdit, RowRead } from '#replica/rowWrites';
import {
  type CountedPackages,
  countOf,
  currentStockOf,
  drawFrom,
  holdsOpenedAlone,
  isCountedAsWeighed,
  isFoundFull,
  isPartUsed,
  leftSealedBy,
  type Opening,
  packageHeld,
  type PackageLeft,
  type Packaging,
  packagingOf,
  type Recount,
  recountEach,
  recountTo,
  stackOf,
  type StockPackage,
} from './domain/packages';
import {
  type StackMeasure,
  stackAmountIn,
  stackMeasure,
} from './domain/stackAmount';
import { isInFreezer } from './domain/pantryItem';
import { dateWhileSealed } from './domain/stackExpiry';
import type { FoundStock } from './domain/stockCount';
import { hasRunOut, packagesStarted, snapStock } from './domain/stockDisplay';
import {
  PANTRY_ITEM_BATCH_DEFAULTS,
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  type PantryItemBatchFields,
  pantryItemBatchRows,
  type PantryItemFields,
  pantryItemRows,
} from './pantryRows.generated';
import type { Size } from './restatedPackages';
import { typedExpiryKind } from './restatedStack';
import { stackMeasureOf } from './stackMeasure';
import {
  bumpStockFields,
  drawInsideFields,
  heldStockFields,
  type PackageContents,
  readingOf,
  remainingAt,
  stackUnitsIn,
  storageOf,
  turnedAt,
} from './stockRows';

type StackRow = PantryItemFields;
type BatchRow = PantryItemBatchFields;

/** A package in use, with the row it is read from. */
type HeldPackage = StockPackage & { readonly batch: BatchRow };

/** A package's date, and what a move in or out of the freezer makes of it. */
type PackageDates = Pick<
  BatchRow,
  | 'expiresOn'
  | 'expiryKind'
  | 'isExpiryManual'
  | 'ifFrozenExpiresOn'
  | 'ifFrozenExpiryKind'
  | 'ifThawedDaysLeft'
  | 'ifThawedExpiryKind'
  | 'wasPastDateWhenFrozen'
  | 'willLoseDateIfFrozen'
  | 'willLoseDateIfThawed'
>;

/** Stock put in a stack at once, in the stack's own unit. */
export interface NewPackage {
  id: string;
  held: number;
  /** What is left of it, where some is gone since it came; else all of it. */
  left?: number | undefined;
  /** What one of it holds; left out, as much as the stack's others. */
  size?: Size | null | undefined;
  portions?: number | null | undefined;
  /** What all of it cost. */
  paid?: Money | null | undefined;
  /** What all of it is worth where nothing was paid: stock a count found. */
  worth?: Money | null | undefined;
  expiresOn?: string | null | undefined;
  /** The dates of the stock it is more of, over a date of its own. */
  datedAs?: PackageDates | undefined;
  store?: BatchRow['store'] | undefined;
  notes?: string | null | undefined;
}

const batchesOf = (edit: RowEdit, stackId: string): BatchRow[] =>
  edit.select(
    pantryItemBatchRows,
    eq(pantryItemBatchRows.pantryItemId, stackId),
  );

/** A stack's packages in use. */
export const activePackagesOf = (
  read: Pick<RowRead, 'select'>,
  stackId: string,
): BatchRow[] =>
  read.select(
    pantryItemBatchRows,
    and(
      eq(pantryItemBatchRows.pantryItemId, stackId),
      eq(pantryItemBatchRows.status, BatchStatus.Active),
    ),
  );

/** What a package's row says it holds; its count where nothing weighs it. */
export const batchHeld = ({
  packageSize,
  remaining,
  quantity,
}: Pick<BatchRow, 'packageSize' | 'remaining' | 'quantity'>): number =>
  packageHeld({
    size: packageSize?.value,
    remaining: remaining?.value,
    otherwise: quantity.value,
  });

/** What one of a package holds: what it says, else as its stack does. */
const packageContents = (
  stack: StackRow,
  { packageSize, portionsPerTrackingUnit }: BatchRow,
): { size: Size | null; portions: number | null } => ({
  size:
    packageSize ??
    (stack.packageSize && {
      value: stack.packageSize.value,
      unitId: stack.packageSize.unit.id,
    }),
  portions: portionsPerTrackingUnit ?? stack.portionsPerTrackingUnit,
});

/** A stack's package as the rules read it, weighed in the stack's package unit. */
function packageOf(
  stack: StackRow,
  batch: BatchRow,
  units: UnitIndex,
): HeldPackage {
  const { size, portions } = packageContents(stack, batch);
  const weighedIn = stack.packageSize?.unit.id;
  return {
    batch,
    id: batch.id,
    isOpened: batch.isOpened,
    openedAt: batch.openedAt,
    expiresOn: batch.expiresOn,
    expiryKind: batch.expiryKind,
    createdAt: batch.createdAt,
    held: batchHeld(batch),
    size:
      size && weighedIn
        ? quantityIn(
            { quantity: size.value, unitId: size.unitId },
            weighedIn,
            units,
          )
        : null,
    portions,
    unitCost: batch.unitPrice && moneyOf(batch.unitPrice.money),
  };
}

const datesOf = (batch: BatchRow): PackageDates => ({
  expiresOn: batch.expiresOn,
  expiryKind: batch.expiryKind,
  isExpiryManual: batch.isExpiryManual,
  ifFrozenExpiresOn: batch.ifFrozenExpiresOn,
  ifFrozenExpiryKind: batch.ifFrozenExpiryKind,
  ifThawedDaysLeft: batch.ifThawedDaysLeft,
  ifThawedExpiryKind: batch.ifThawedExpiryKind,
  wasPastDateWhenFrozen: batch.wasPastDateWhenFrozen,
  willLoseDateIfFrozen: batch.willLoseDateIfFrozen,
  willLoseDateIfThawed: batch.willLoseDateIfThawed,
});

/** What a package's row shows once it holds `held` of the stack's unit. */
const heldIn = (
  { packageSize, portionsPerTrackingUnit }: BatchRow,
  held: number,
): Pick<BatchRow, 'quantity' | 'remaining'> => ({
  quantity: {
    __typename: 'Quantity',
    value: countOf({
      held,
      size: packageSize?.value ?? null,
      portions: portionsPerTrackingUnit,
    }),
  },
  remaining:
    packageSize &&
    readingOf(snapStock(held * packageSize.value), packageSize.unitId),
});

/** `size` in the unit the stack weighs its packages in, where it converts. */
function weighedAsStack(
  stack: StackRow,
  size: Size | null,
  units: UnitIndex,
): Size | null {
  const unitId = stack.packageSize?.unit.id;
  const value =
    size && unitId
      ? quantityIn({ quantity: size.value, unitId: size.unitId }, unitId, units)
      : null;
  return unitId && value !== null ? { value, unitId } : size;
}

const sizeOf = ({ packageSize }: Pick<StackRow, 'packageSize'>): Size | null =>
  packageSize && { value: packageSize.value, unitId: packageSize.unit.id };

const priceOf = (
  { amount, currencyCode }: Money,
  held: number,
  unitId: string,
): NonNullable<BatchRow['unitPrice']> => ({
  __typename: 'UnitPrice',
  money: {
    __typename: 'CurrencyAmount',
    amount: decimalOf(amount / held, RATE_SCALE),
    currencyCode,
  },
  per: figureIn(1, unitId),
});

const totalOf = ({
  amount,
  currencyCode,
}: Money): NonNullable<BatchRow['totalPrice']> => ({
  __typename: 'CurrencyAmount',
  amount: decimalOf(amount, AMOUNT_SCALE),
  currencyCode,
});

/** The number the stack's next package takes. */
const nextBatchNumber = (edit: RowEdit, stackId: string): number =>
  1 +
  Math.max(
    0,
    ...batchesOf(edit, stackId).map(({ batchNumber }) => batchNumber),
  );

/** A package's row, put beside the stack's others and numbered after them. */
function putPackage(
  edit: RowEdit,
  stack: StackRow,
  pack: NewPackage,
  now: string,
  units: UnitIndex,
): void {
  if (pack.held <= 0 || edit.read(PANTRY_ITEM_BATCH_TABLE, pack.id)) return;
  const { held, left = held, size = sizeOf(stack), expiresOn = null } = pack;
  const { paid } = pack;
  const value = paid ?? pack.worth;
  const weighed = weighedAsStack(stack, size, units);
  const row: BatchRow = {
    ...PANTRY_ITEM_BATCH_DEFAULTS.fields,
    id: pack.id,
    pantryItemId: stack.id,
    batchNumber: nextBatchNumber(edit, stack.id),
    createdAt: now,
    updatedAt: now,
    packageSize: weighed && readingOf(weighed.value, weighed.unitId),
    portionsPerTrackingUnit: pack.portions ?? stack.portionsPerTrackingUnit,
    expiresOn,
    expiryKind: typedExpiryKind(expiresOn),
    isExpiryManual: expiresOn !== null,
    ...pack.datedAs,
    store: pack.store ?? null,
    notes: pack.notes ?? null,
    ...(value && {
      unitPrice: priceOf(value, held, stack.trackingUnit.id),
      totalCost: totalOf({ ...value, amount: (value.amount * left) / held }),
    }),
    // Only a purchase has a total: the sign-up upload sends a price for it alone.
    ...(paid && {
      totalPrice: totalOf(paid),
      purchase: {
        __typename: 'Purchase',
        id: pack.id,
        purchasedAt: now,
        version: NEW_ROW_VERSION,
      },
    }),
  };
  edit.put(PANTRY_ITEM_BATCH_TABLE, { ...row, ...heldIn(row, left) });
}

interface PackagedStack {
  stack: StackRow;
  units: UnitIndex;
  packages: HeldPackage[];
}

/** The stock a stack's own row holds, as the package it came in. */
function firstPackageOf(stack: StackRow): NewPackage {
  return {
    id: stack.id,
    held: packageHeld({
      size: stack.packageSize?.value,
      remaining: stack.remaining?.value,
      otherwise: stack.heldQuantity.value,
    }),
    paid: stack.totalCost && moneyOf(stack.totalCost),
    expiresOn: stack.expiresOn,
    store: stack.store,
  };
}

/**
 * A stack and its packages in use. One a build before packages made holds its
 * stock on its own row alone, which becomes its first package.
 */
function packaged(
  edit: RowEdit,
  stackId: string,
  now: string,
  units: UnitIndex = unitsReadIn(edit),
): PackagedStack | null {
  const stack = edit.read(PANTRY_ITEM_TABLE, stackId);
  if (!stack) return null;
  if (batchesOf(edit, stackId).length === 0) {
    putPackage(edit, stack, firstPackageOf(stack), now, units);
  }
  return {
    stack,
    units,
    packages: activePackagesOf(edit, stackId).map(batch =>
      packageOf(stack, batch, units),
    ),
  };
}

const packagingIn = (stack: StackRow, units: UnitIndex): Packaging =>
  packagingOf(units.get(stack.trackingUnit.id));

const countsPackages = (stack: StackRow, units: UnitIndex): boolean =>
  packagingIn(stack, units).isCounted;

/** A stack's figures and date as its packages say them. */
function readOff(
  stack: StackRow,
  packages: readonly StockPackage[],
  units: UnitIndex,
  shown?: StackRow['displayAmount'],
): Partial<StackRow> {
  const stock = stackOf(packages);
  const { portionUnit } = stack;
  const inside: StackRow = {
    ...stack,
    heldQuantity: figureIn(stock.held, stack.trackingUnit.id),
    stockBreakdown: {
      ...stack.stockBreakdown,
      fullPackages: stock.fullPackages,
    },
    remaining: stack.packageSize ? remainingAt(stack, stock.remaining) : null,
    remainingPortions:
      portionUnit && stock.remainingPortions !== null
        ? figureIn(stock.remainingPortions, portionUnit.id)
        : null,
  };
  const { remaining, remainingPortions, stockBreakdown } = inside;
  return {
    quantity: { __typename: 'Quantity', value: stock.quantity },
    remaining,
    remainingPortions,
    stockBreakdown,
    ...heldStockFields(inside, stock.held, units, shown),
    activeBatchCount: packages.length,
    expiresOn: stock.expiresOn,
    expiryKind: stock.expiryKind,
    earliestBatchExpiresOn: stock.expiresOn,
  };
}

/** The stack written from the packages it holds now. */
function restack(
  edit: RowEdit,
  stackId: string,
  now: string,
  units: UnitIndex,
): void {
  const stack = edit.read(PANTRY_ITEM_TABLE, stackId);
  if (!stack) return;
  const active = activePackagesOf(edit, stackId);
  const packages = active.map(batch => packageOf(stack, batch, units));
  // A part-used package is an open one, whoever left it so, and is drawn first.
  // Only an opening or a use says the day, and with none a full one is sealed.
  for (const { batch, held } of countsPackages(stack, units) ? packages : []) {
    const isOpened = isPartUsed(held);
    if (isOpened ? !batch.isOpened : batch.isOpened && !batch.openedAt) {
      edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, { isOpened });
    }
  }
  const { quantity, value } = stackOf(packages);
  edit.patch(PANTRY_ITEM_TABLE, stackId, {
    ...readOff(stack, packages, units),
    wasPastDateWhenFrozen: active.some(batch => batch.wasPastDateWhenFrozen),
    totalCost: value && totalOf(value),
    // Over every package held, one part used counted whole, as the server's.
    unitCost:
      value && quantity > 0
        ? priceOf(value, quantity, stack.trackingUnit.id)
        : null,
    updatedAt: now,
  });
}

/** When a package is opened, and the batch its sealed ones are set apart in. */
export interface Opened {
  /** The person's own day, which its opened life counts from. */
  today: string | null;
  /** The id of that batch; null where only the server names it. */
  sealedId: string | null;
}

/** What a batch's row shows once it holds `held`, worth its share of what it was. */
const leftIn = (
  { batch, held: was }: HeldPackage,
  held: number,
): Pick<BatchRow, 'quantity' | 'remaining' | 'totalCost'> => {
  const worth = batch.totalCost && moneyOf(batch.totalCost);
  return {
    ...heldIn(batch, held),
    totalCost:
      worth &&
      totalOf({ ...worth, amount: was > 0 ? (worth.amount * held) / was : 0 }),
  };
};

/** The date a batch takes once opened; in the freezer only the server knows it. */
const datesOnceOpened = (
  stack: StackRow,
  batch: BatchRow,
  today: string | null,
) =>
  today === null || isInFreezer(storageOf(stack))
    ? null
    : dateOnceOpened(batch, stack.item.shelfLifeOpenedDays, today);

/** The date a batch had before it was opened, for stock of it still sealed. */
const datesWhileSealed = (stack: StackRow, batch: BatchRow) =>
  isInFreezer(storageOf(stack))
    ? null
    : dateWhileSealed(
        { ...storageOf(stack), shelfLifeDays: stack.item.shelfLifeDays },
        batch,
      );

/** The dates more of `pack` takes: its own, or while it was sealed where it is open. */
const datesForMoreOf = (
  { stack, units }: Pick<PackagedStack, 'stack' | 'units'>,
  pack: HeldPackage,
): PackageDates => ({
  ...datesOf(pack.batch),
  ...(holdsOpenedAlone(pack, packagingIn(stack, units)) &&
    datesWhileSealed(stack, pack.batch)),
});

/**
 * Opens a package of a batch that holds `held`: the batch keeps what is opened,
 * and what stays sealed is a batch of the same purchase, price and arrival.
 */
function openIn(
  edit: RowEdit,
  { stack, units }: Pick<PackagedStack, 'stack' | 'units'>,
  { pack, held }: { pack: HeldPackage; held: number },
  { opening, today, sealedId }: Opened & { opening: Opening },
  now: string,
): void {
  const { batch } = pack;
  const sealed = leftSealedBy(opening, held, packagingIn(stack, units));
  if (sealed === null) {
    edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
      ...leftIn(pack, held),
      isOpened: false,
      updatedAt: now,
    });
    return;
  }
  const isSetApart =
    sealed > 0 && !!sealedId && !edit.read(PANTRY_ITEM_BATCH_TABLE, sealedId);
  if (isSetApart) {
    edit.put(PANTRY_ITEM_BATCH_TABLE, {
      ...batch,
      ...leftIn(pack, sealed),
      id: sealedId,
      batchNumber: nextBatchNumber(edit, stack.id),
      isOpened: false,
      version: NEW_ROW_VERSION,
      updatedAt: now,
    });
  }
  edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
    ...leftIn(pack, isSetApart ? snapStock(held - sealed) : held),
    ...datesOnceOpened(stack, batch, today),
    isOpened: true,
    openedAt: now,
    updatedAt: now,
  });
}

/**
 * Packages left holding what a change says; one that holds nothing is used up.
 * A use opens a batch nobody had, and a count seals one it finds full again.
 */
function leave(
  edit: RowEdit,
  held: PackagedStack,
  left: readonly PackageLeft[],
  now: string,
  opens: Opened | null,
): void {
  const { stack, units, packages } = held;
  const byId = new Map(packages.map(pack => [pack.id, pack]));
  const isCounted = countsPackages(stack, units);
  for (const change of left) {
    const pack = byId.get(change.id);
    if (!pack) continue;
    const { batch } = pack;
    if (opens && change.held > 0 && batch.openedAt === null) {
      openIn(
        edit,
        held,
        { pack, held: change.held },
        { ...opens, opening: { by: 'use' } },
        now,
      );
      continue;
    }
    const isSealedAgain =
      isCounted &&
      batch.openedAt !== null &&
      isFoundFull(pack.held, change.held);
    edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
      ...leftIn(pack, change.held),
      ...(change.held === 0 && {
        status: BatchStatus.Depleted,
        depletedAt: now,
      }),
      ...(isSealedAgain && {
        ...datesWhileSealed(stack, batch),
        isOpened: false,
        openedAt: null,
      }),
      updatedAt: now,
    });
  }
}

/**
 * Opens a package of a batch a person says they opened: `opened` of it, else as
 * its unit says. The stack holds what it did, and reads a sooner date.
 */
export function openBatch(
  edit: RowEdit,
  batchId: string,
  { opened, ...rest }: Opened & { opened: number | null },
  now: string,
): void {
  const batch = edit.read(PANTRY_ITEM_BATCH_TABLE, batchId);
  const stack = batch && edit.read(PANTRY_ITEM_TABLE, batch.pantryItemId);
  if (!stack || batch.openedAt !== null) return;
  const units = stackUnitsIn(edit, stack);
  const pack = packageOf(stack, batch, units);
  const inUse = activePackagesOf(edit, stack.id).length;
  openIn(
    edit,
    { stack, units },
    { pack, held: pack.held },
    {
      ...rest,
      sealedId: isCountedAsWeighed({
        quantity: batch.quantity.value,
        held: pack.held,
        remainingNetWeight: batch.remaining?.value ?? null,
      })
        ? rest.sealedId
        : null,
      opening: { by: 'hand', opened },
    },
    now,
  );
  const dates = datesOnceOpened(stack, batch, rest.today);
  edit.patch(PANTRY_ITEM_TABLE, stack.id, {
    lastUsedAt: now,
    activeBatchCount:
      stack.activeBatchCount + activePackagesOf(edit, stack.id).length - inUse,
    ...(dates &&
      (!stack.expiresOn || dates.expiresOn < stack.expiresOn) && {
        ...dates,
        earliestBatchExpiresOn: dates.expiresOn,
      }),
  });
}

const throwOut = (
  edit: RowEdit,
  batch: BatchRow,
  wasteReason: WasteReason | null,
  now: string,
) => {
  edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
    ...heldIn(batch, 0),
    totalCost: batch.totalCost && { ...batch.totalCost, amount: '0' },
    status: BatchStatus.Wasted,
    wasteReason,
    depletedAt: now,
    updatedAt: now,
  });
};

/** What a package holds, as a move of its stack states it. */
const contentsOf = (stack: StackRow, batch: BatchRow): PackageContents => {
  const { size, portions } = packageContents(stack, batch);
  return {
    size: size && { netWeight: size.value, netWeightUnitId: size.unitId },
    portions,
  };
};

/** What one of a package holds, by its own size and portions. */
export const packageMeasureOf = (
  stack: StackRow,
  batch: BatchRow,
): StackMeasure =>
  stackMeasure({
    unitId: stack.trackingUnit.id,
    ...packageContents(stack, batch),
    portionUnitId: stack.portionUnit?.id,
  });

/** New stock is good, so it ends the state of a stack that held none. */
const stockedAgain = ({
  condition,
}: Pick<StackRow, 'condition'>): Pick<StackRow, 'condition'> => ({
  condition:
    condition === ItemCondition.Expired || condition === ItemCondition.Spoiled
      ? ItemCondition.Good
      : condition,
});

/** Puts stock in a held stack as a package of its own. */
export function addPackage(
  edit: RowEdit,
  stackId: string,
  pack: NewPackage,
  now: string,
  units?: UnitIndex,
): void {
  const held = packaged(edit, stackId, now, units);
  if (!held) return;
  putPackage(edit, held.stack, pack, now, held.units);
  restack(edit, stackId, now, held.units);
  if (
    held.packages.length === 0 ||
    held.stack.condition === ItemCondition.Expired
  ) {
    edit.patch(PANTRY_ITEM_TABLE, stackId, stockedAgain(held.stack));
  }
}

/** `added`'s stock as the held `stack` would hold it; null where the units do not convert. */
function joining(
  stack: StackRow,
  added: StackRow,
  units: UnitIndex,
): Pick<NewPackage, 'held' | 'size' | 'portions'> | null {
  const unitId = stack.trackingUnit.id;
  const amount = {
    quantity: added.heldQuantity.value,
    unitId: added.trackingUnit.id,
  };
  // What the purchase says its own packages hold comes before the stack's.
  const held =
    stackAmountIn(amount, unitId, stackMeasureOf(added), units) ??
    stackAmountIn(amount, unitId, stackMeasureOf(stack), units);
  if (held === null) return null;
  // Its contents spread over the stack's own unit: 700 g a dozen is per egg.
  const counted = units.get(unitId)?.type === UnitType.Count;
  const size = sizeOf(added);
  return {
    held,
    size: !counted
      ? null
      : size && held > 0
      ? { ...size, value: snapStock((size.value * amount.quantity) / held) }
      : undefined,
    portions:
      added.portionUnitId === stack.portionUnitId && held === amount.quantity
        ? added.portionsPerTrackingUnit
        : undefined,
  };
}

/** Which of `stacks` `added` joins: the same food, in its unit before one that converts. */
function stackJoined(
  stacks: readonly StackRow[],
  added: StackRow,
  units: UnitIndex,
) {
  const food = { itemId: added.itemId, name: added.itemName };
  const inItsUnit = (stack: StackRow) =>
    Number(stack.trackingUnit.id === added.trackingUnit.id);
  const held = stacks
    .filter(
      ({ pantryId, itemId, itemName }) =>
        pantryId === added.pantryId &&
        sameFood({ itemId, name: itemName }, food),
    )
    .sort(
      (a, b) =>
        inItsUnit(b) - inItsUnit(a) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
  for (const stack of held) {
    const joined = joining(stack, added, units);
    if (joined) return { stackId: stack.id, joined };
  }
  return null;
}

interface LandingOptions {
  ownsRows?: boolean | undefined;
  /** What the add says of its package. */
  notes?: string | null | undefined;
}

/** Lands `added` on a phone that owns its rows; the id of the stack it is in. */
function landOwned(
  edit: RowEdit,
  added: StackRow,
  stacks: readonly StackRow[],
  units: UnitIndex,
  notes: string | null,
): string {
  const now = added.createdAt;
  const target = stackJoined(stacks, added, units);
  const first = { ...firstPackageOf(added), notes };
  if (!target) {
    edit.put(PANTRY_ITEM_TABLE, added);
    putPackage(edit, added, first, now, units);
    restack(edit, added.id, now, units);
    return added.id;
  }
  addPackage(
    edit,
    target.stackId,
    // The stack keeps its own storage notes, so the add's go with its package.
    { ...first, ...target.joined, notes: notes ?? added.storageNotes },
    now,
    units,
  );
  return target.stackId;
}

/**
 * Lands the stacks a write makes. With a server each row stands as it is, as
 * the server decides what it joins; on a phone that owns its rows the stock
 * joins the stack of the same food, one landed before it included, else starts
 * one, as a package either way.
 */
export function landStacks(
  edit: RowEdit,
  added: readonly StackRow[],
  { ownsRows, notes = null }: LandingOptions,
): void {
  const landing = added.filter(({ id }) => !edit.read(PANTRY_ITEM_TABLE, id));
  if (!ownsRows) {
    landing.forEach(stack => edit.put(PANTRY_ITEM_TABLE, stack));
    return;
  }
  if (landing.length === 0) return;
  const units = unitsReadIn(edit);
  const pantryIds = [...new Set(landing.map(({ pantryId }) => pantryId))];
  const held = new Map(
    edit
      .select(pantryItemRows, inArray(pantryItemRows.pantryId, pantryIds))
      .map(stack => [stack.id, stack]),
  );
  for (const stack of landing) {
    const id = landOwned(edit, stack, [...held.values()], units, notes);
    const landed = edit.read(PANTRY_ITEM_TABLE, id);
    if (landed) held.set(id, landed);
  }
}

/** `landStacks`, for a write that makes one. */
export const landStack = (
  edit: RowEdit,
  added: StackRow,
  options: LandingOptions,
): void => landStacks(edit, [added], options);

/** What a use takes: a figure in the stack's unit, and the amount as stated. */
export interface PackageDraw {
  /** In the stack's own unit, less than zero; null where it does not convert. */
  delta: number | null;
  stated?: { amount: number; unitId: string } | null | undefined;
  /** Taken from this package alone. */
  batchId?: string | null | undefined;
}

/**
 * What a draw leaves in the packages it changes, in the order they are used. An
 * amount of what they hold (250 g of a bag) comes from each at its own size;
 * one in the stack's unit comes as it is. Null where nothing here converts it.
 */
function leftByDraw(
  { stack, units, packages }: PackagedStack,
  { delta, stated, batchId }: PackageDraw,
): PackageLeft[] | null {
  const unitId = stack.trackingUnit.id;
  const from = batchId ? packages.filter(({ id }) => id === batchId) : packages;
  const inside =
    stated &&
    quantityIn({ quantity: 1, unitId: stated.unitId }, unitId, units) === null
      ? stated
      : null;
  const holds = ({ batch }: HeldPackage) =>
    inside
      ? stackAmountIn(
          { quantity: 1, unitId },
          inside.unitId,
          packageMeasureOf(stack, batch),
          units,
        ) ?? 0
      : 0;
  if (inside && from.some(pack => holds(pack) > 0)) {
    return drawFrom(from, inside.amount, holds);
  }
  return delta === null ? null : drawFrom(from, -delta);
}

/** The packages once `left` says what the changed ones hold; used-up ones go. */
function afterChange<T extends StockPackage>(
  packages: readonly T[],
  left: readonly PackageLeft[],
): T[] {
  const changed = new Map(left.map(pack => [pack.id, pack.held]));
  return packages
    .map(pack => ({ ...pack, held: changed.get(pack.id) ?? pack.held }))
    .filter(pack => pack.held > 0);
}

/**
 * A stack's figures once drawn on, as the packages the device knows it holds
 * say. Of ones it does not, only the total is known until the server answers.
 */
function drawnStockFields(
  held: PackagedStack,
  { delta, stated, batchId }: PackageDraw,
  after: readonly StockPackage[] | null,
  now: string,
): Partial<StackRow> | null {
  const { stack, units, packages } = held;
  const batch = packages.find(({ id }) => id === batchId)?.batch;
  const inUse =
    stack.activeBatchCount + (after ? after.length - packages.length : 0);
  if (isInStep(stack, packages) && (batch || !batchId)) {
    return (
      after && {
        ...readOff(stack, after, units),
        activeBatchCount: inUse,
        ...turnedAt(stack, stackOf(after).held, now),
        lastUsedAt: now,
      }
    );
  }
  const inside =
    stated && drawInsideFields(stack, stated.amount, stated.unitId, now, units);
  const drawn =
    inside ??
    (delta === null
      ? null
      : bumpStockFields(
          stack,
          delta,
          now,
          units,
          batch && contentsOf(stack, batch),
        ));
  return (
    drawn && {
      ...drawn,
      ...(batch && { activeBatchCount: Math.max(0, inUse) }),
    }
  );
}

/**
 * Takes stock out of a stack. On a phone that owns its rows each package gives
 * its part; else the stack shows what is left until the server answers, and of
 * its packages only one the draw names.
 */
export function drawStock(
  edit: RowEdit,
  stackId: string,
  { opens, ...draw }: PackageDraw & { opens: Opened | null },
  { now, ownsRows }: { now: string; ownsRows: boolean | undefined },
): void {
  if (ownsRows) {
    const held = packaged(edit, stackId, now);
    if (!held) return;
    leave(edit, held, leftByDraw(held, draw) ?? [], now, opens);
    restack(edit, stackId, now, held.units);
    edit.patch(PANTRY_ITEM_TABLE, stackId, { lastUsedAt: now });
    return;
  }
  const stack = edit.read(PANTRY_ITEM_TABLE, stackId);
  if (!stack) return;
  const { stated, batchId } = draw;
  const units = stackUnitsIn(edit, stack, stated ? [stated.unitId] : []);
  const packages = packagesOf(stack, activePackagesOf(edit, stackId), units);
  const held = { stack, units, packages };
  const left = leftByDraw(held, draw);
  if (batchId && left) leave(edit, held, left, now, opens);
  // Its rows say what a batch the draw names is left as, one set apart included.
  const after = batchId
    ? packagesOf(stack, activePackagesOf(edit, stackId), units)
    : left && afterChange(packages, left);
  const fields = drawnStockFields(held, draw, left && after, now);
  if (fields) edit.patch(PANTRY_ITEM_TABLE, stackId, fields);
  endPackages(edit, stackId, now);
}

/**
 * Marks a stack's packages used up once a write leaves none of it, where the
 * server owns them: the day it ran out reads the same before its answer.
 */
export function endPackages(edit: RowEdit, stackId: string, now: string): void {
  const stack = edit.read(PANTRY_ITEM_TABLE, stackId);
  if (!stack || !hasRunOut({ heldQuantity: stack.heldQuantity.value })) return;
  const units = stackUnitsIn(edit, stack);
  for (const batch of activePackagesOf(edit, stackId)) {
    edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
      ...leftIn(packageOf(stack, batch, units), 0),
      status: BatchStatus.Depleted,
      depletedAt: now,
      updatedAt: now,
    });
  }
  edit.patch(PANTRY_ITEM_TABLE, stackId, { activeBatchCount: 0 });
}

/** What a count states of a stack: an amount of it, or its packages. */
export type CountedStock = (
  | {
      readonly packages?: undefined;
      /** In the stack's own unit. */
      readonly held: number;
      /** In the unit its packages are weighed in; it decides over `held`. */
      readonly remainingNetWeight?: number;
    }
  | { readonly packages: CountedPackages }
) & {
  /** Where stock beyond the record goes. */
  readonly found?: FoundStock;
};

/** A stack and its packages as the rules read them, each with a row or not. */
interface PackagesRead {
  readonly stack: StackRow;
  readonly units: UnitIndex;
  readonly packages: readonly StockPackage[];
}

/**
 * The recount a count asks of `packages`, in what each of them weighs where it
 * is `weighedBy` a size, else in the stack's own unit.
 */
function recountOf(
  { stack, units, packages }: PackagesRead,
  count: CountedStock,
): Recount & { weighedBy: number | null } {
  if (count.packages) {
    return { ...recountEach(packages, count.packages), weighedBy: null };
  }
  const { held, remainingNetWeight } = count;
  const refills = countsPackages(stack, units);
  const size = stack.packageSize?.value;
  return remainingNetWeight !== undefined &&
    size &&
    packages.every(pack => pack.size !== null)
    ? {
        ...recountTo(packages, remainingNetWeight, {
          refills,
          per: pack => pack.size ?? 0,
        }),
        weighedBy: size,
      }
    : { ...recountTo(packages, held, { refills }), weighedBy: null };
}

/** `held` packages of a stack, each as its default says. */
const ownPackage = (stack: StackRow, held: number): StockPackage => ({
  id: stack.id,
  isOpened: false,
  openedAt: null,
  expiresOn: stack.expiresOn,
  expiryKind: stack.expiryKind,
  createdAt: stack.createdAt,
  held,
  size: stack.packageSize?.value ?? null,
  portions: stack.portionsPerTrackingUnit,
  unitCost: null,
});

/** A stack's stock as the one package it could be, for one held out of step. */
const asOnePackage = (stack: StackRow, held: number): StockPackage => ({
  ...ownPackage(stack, held),
  size:
    stack.packageSize && stack.remaining
      ? stack.remaining.value / held
      : stack.packageSize?.value ?? null,
  portions: stack.remainingPortions
    ? stack.remainingPortions.value / held
    : stack.portionsPerTrackingUnit,
});

/**
 * What a count leaves the server's packages holding, by the rule it moves them:
 * stock found joins the current package, unless that is an opened one alone,
 * it was bought, the count gives it a date, or it states one amount and no
 * place for it.
 */
function packagesCounted(
  held: PackagesRead,
  count: CountedStock,
): StockPackage[] {
  const { stack, units, packages } = held;
  const { left, found, weighedBy } = recountOf(held, count);
  const extra = found / (weighedBy ?? 1);
  const soonest = currentStockOf(packages);
  const current =
    soonest && !holdsOpenedAlone(soonest, packagingIn(stack, units))
      ? soonest
      : undefined;
  const joins = count.found
    ? count.found.from !== 'bought' && count.found.expiresOn === null
    : count.packages !== undefined;
  const changed = new Map(left.map(pack => [pack.id, pack.held]));
  const after = packages.map(pack => ({
    ...pack,
    held:
      (changed.get(pack.id) ?? pack.held) +
      (joins && pack === current ? extra : 0),
  }));
  const beside: StockPackage | null =
    extra > 0 && !(joins && current)
      ? {
          ...ownPackage(stack, extra),
          ...foundDates(count.found, current ?? null),
        }
      : null;
  return [...after, ...(beside ? [beside] : [])].filter(pack => pack.held > 0);
}

/**
 * The date of found stock: the one given it, else the current stock's. What was
 * bought has none until the server estimates it.
 */
const foundDates = (
  found: CountedStock['found'],
  current: Pick<StockPackage, 'expiresOn' | 'expiryKind'> | null,
): Pick<StockPackage, 'expiresOn' | 'expiryKind'> => {
  if (found?.from === 'bought') return { expiresOn: null, expiryKind: null };
  return found?.expiresOn
    ? {
        expiresOn: found.expiresOn,
        expiryKind: typedExpiryKind(found.expiresOn),
      }
    : {
        expiresOn: current?.expiresOn ?? null,
        expiryKind: current?.expiryKind ?? null,
      };
};

/** The packages of a stack that hold something. */
const packagesOf = (
  stack: StackRow,
  active: readonly BatchRow[],
  units: UnitIndex,
): HeldPackage[] =>
  active
    .map(batch => packageOf(stack, batch, units))
    .filter(pack => pack.held > 0);

/** Whether a stack's packages add up to what it shows. */
const isInStep = (
  { heldQuantity }: StackRow,
  packages: readonly StockPackage[],
): boolean => stackOf(packages).held === snapStock(heldQuantity.value);

/** The stock a stack shows, as the packages `active` where they add up to it. */
function packagesShown(
  stack: StackRow,
  active: readonly BatchRow[],
  units: UnitIndex,
): PackagesRead {
  const rows = packagesOf(stack, active, units);
  const total = stack.heldQuantity.value;
  const packages = isInStep(stack, rows)
    ? rows
    : total > 0
    ? [asOnePackage(stack, total)]
    : [];
  return { stack, units, packages };
}

/**
 * How many packages a stack holds once they divide into `pieces`. A count
 * states packages alone, which the server places by each one's own size.
 */
export function packagesDividing(
  stack: StackRow,
  active: readonly BatchRow[],
  pieces: number,
  units: UnitIndex,
): number {
  const own = stack.portionsPerTrackingUnit ?? 1;
  const { packages } = packagesShown(stack, active, units);
  const { left, found } = recountTo(packages, pieces, {
    refills: true,
    per: pack => pack.portions ?? own,
    whole: own,
  });
  return snapStock(
    afterChange(packages, left).reduce(
      (sum, { held }) => sum + held,
      found / own,
    ),
  );
}

/** How many packages a stack holds once they weigh `remainingNetWeight`. */
export const packagesWeighing = (
  stack: StackRow,
  active: readonly BatchRow[],
  remainingNetWeight: number,
  units: UnitIndex,
): number =>
  packagesCounted(packagesShown(stack, active, units), {
    held: stack.heldQuantity.value,
    remainingNetWeight,
  }).reduce((sum, { held }) => sum + packagesStarted(held), 0);

/** A stack's figures once counted, until the server that owns its packages answers. */
export function countedStockFields(
  read: Pick<RowRead, 'select'>,
  stack: StackRow,
  count: CountedStock,
  now: string,
  shown?: StackRow['displayAmount'],
): Partial<StackRow> {
  const units = stackUnitsIn(read, stack);
  const held = packagesShown(stack, activePackagesOf(read, stack.id), units);
  const { packages } = held;
  const total = stack.heldQuantity.value;
  const after = packagesCounted(held, count);
  const fields = readOff(stack, after, units, shown);
  return {
    ...fields,
    ...turnedAt(stack, fields.heldQuantity?.value ?? total, now),
    // One amount is the person's own count of the packages, a part-used one whole.
    ...(!count.packages && {
      quantity: { __typename: 'Quantity', value: count.held },
      ...(count.remainingNetWeight !== undefined && {
        remaining: remainingAt(stack, count.remainingNetWeight),
      }),
    }),
    activeBatchCount:
      after.length > 0
        ? stack.activeBatchCount + after.length - packages.length
        : 0,
    ...(total <= 0 && after.length > 0 && stockedAgain(stack)),
  };
}

/** How stock a count found that was here comes: worth and dated as the stack's is. */
function foundHere(
  held: PackagedStack,
  extra: number,
  expiresOn: string | null | undefined,
): Partial<NewPackage> {
  const { value, held: holds } = stackOf(held.packages);
  const current = currentStockOf(held.packages);
  return {
    // So a miscount and its correction cancel.
    worth:
      value && holds
        ? { ...value, amount: (value.amount * extra) / holds }
        : null,
    ...(expiresOn
      ? { expiresOn }
      : { datedAs: current && datesForMoreOf(held, current) }),
  };
}

/** Sets a stack to what was counted: less is drawn, more is found stock. */
export function recountPackages(
  edit: RowEdit,
  stackId: string,
  { packageId, ...count }: CountedStock & { packageId: string },
  now: string,
): void {
  const held = packaged(edit, stackId, now);
  if (!held) return;
  const { stack, units, packages } = held;
  const { left, found, weighedBy } = recountOf(held, count);
  leave(edit, held, left, now, null);
  const extra = found / (weighedBy ?? 1);
  const place = count.found;
  const isBought = place?.from === 'bought';
  putPackage(
    edit,
    stack,
    {
      id: packageId,
      ...(isBought
        ? {
            // Packages are bought whole: the open one was opened since.
            held: count.packages ? packagesStarted(extra) : extra,
            left: extra,
            paid: place.paid,
          }
        : { held: extra, ...foundHere(held, extra, place?.expiresOn) }),
    },
    now,
    units,
  );
  restack(edit, stackId, now, units);
  const isRestocked = isBought && stack.condition === ItemCondition.Expired;
  if (found > 0 && (packages.length === 0 || isRestocked)) {
    edit.patch(PANTRY_ITEM_TABLE, stackId, stockedAgain(stack));
  }
}

/** Throws one package out whole. */
export function wastePackage(
  edit: RowEdit,
  stackId: string,
  batchId: string,
  reason: WasteReason | null,
  now: string,
): void {
  const held = packaged(edit, stackId, now);
  const wasted = held?.packages.find(({ id }) => id === batchId);
  if (!held || !wasted) return;
  throwOut(edit, wasted.batch, reason, now);
  restack(edit, stackId, now, held.units);
  edit.patch(PANTRY_ITEM_TABLE, stackId, { lastUsedAt: now });
}

/**
 * Throws out the packages dated before `today`, or the whole of a stack held
 * outside packages. The stack is spoiled once none is left.
 */
export function discardExpiredPackages(
  edit: RowEdit,
  stackId: string,
  today: string,
  { now, ownsRows }: { now: string; ownsRows: boolean | undefined },
): void {
  const stack = edit.read(PANTRY_ITEM_TABLE, stackId);
  if (!stack || hasRunOut({ heldQuantity: stack.heldQuantity.value })) return;
  const isPast = ({ expiresOn }: Pick<StockPackage, 'expiresOn'>) =>
    isDiscardedOn(expiresOn, today);
  const isDiscarded = ownsRows
    ? discardOwned(edit, stack, isPast, now)
    : discardShown(edit, stack, isPast, now);
  const left = isDiscarded && edit.read(PANTRY_ITEM_TABLE, stackId);
  if (!left) return;
  edit.patch(PANTRY_ITEM_TABLE, stackId, {
    lastUsedAt: now,
    condition: hasRunOut({ heldQuantity: left.heldQuantity.value })
      ? ItemCondition.Spoiled
      : stack.condition === ItemCondition.Expired
      ? ItemCondition.Good
      : stack.condition,
  });
}

type IsPast = (pack: Pick<StockPackage, 'expiresOn'>) => boolean;

/** On a phone that owns its rows; whether anything went. */
function discardOwned(
  edit: RowEdit,
  { id }: StackRow,
  isPast: IsPast,
  now: string,
): boolean {
  const held = packaged(edit, id, now);
  if (!held) return false;
  const { stack, packages, units } = held;
  const expired =
    stack.activeBatchCount === 0 ? packages : packages.filter(isPast);
  if (expired.length === 0) return false;
  for (const { batch } of expired) {
    throwOut(edit, batch, WasteReason.Expired, now);
  }
  restack(edit, id, now, units);
  return true;
}

/**
 * Until the server that owns the packages answers; whether anything went. What
 * the rows hold beyond what the stack shows is used already, in their order.
 * With no row held, a sole package is dated as its stack, and of several only
 * the server knows which.
 */
function discardShown(
  edit: RowEdit,
  stack: StackRow,
  isPast: IsPast,
  now: string,
): boolean {
  const { id, activeBatchCount } = stack;
  const units = stackUnitsIn(edit, stack);
  const rows = packagesOf(stack, activePackagesOf(edit, id), units);
  const total = stack.heldQuantity.value;
  const take = (held: number, batchId: string | null) => {
    drawStock(
      edit,
      id,
      { delta: -held, batchId, opens: null },
      { now, ownsRows: false },
    );
  };
  if (rows.length === 0) {
    const isWhole =
      activeBatchCount === 0 || (activeBatchCount === 1 && isPast(stack));
    if (isWhole) take(total, null);
    return isWhole;
  }
  const used = drawFrom(rows, stackOf(rows).held - total);
  leave(edit, { stack, units, packages: rows }, used, now, null);
  const packages = afterChange(rows, used);
  const expired = packages.filter(isPast);
  if (expired.length === 0) return false;
  for (const { batch, held } of expired) {
    take(held, batch.id);
    throwOut(edit, batch, WasteReason.Expired, now);
  }
  const { expiresOn, expiryKind } = stackOf(
    packages.filter(pack => !isPast(pack)),
  );
  edit.patch(PANTRY_ITEM_TABLE, id, {
    expiresOn,
    expiryKind,
    earliestBatchExpiresOn: expiresOn,
  });
  return true;
}

/** The stack's stock put in packages, before a change that is read off them. */
export const ensurePackaged = (
  edit: RowEdit,
  stackId: string,
  now: string,
): void => {
  packaged(edit, stackId, now);
};

/**
 * The packages once the stack states a new size or portion count: portions
 * divide every one of them, a first size weighs the unweighed, and no size
 * unweighs all. Weighed ones keep their own, as only new stock comes in the new.
 */
export function repackPackages(
  edit: RowEdit,
  stackId: string,
  restated: { size?: Size | null | undefined; portions?: number | undefined },
  now: string,
): void {
  const held = packaged(edit, stackId, now);
  if (!held) return;
  const { size, portions } = restated;
  for (const pack of held.packages) {
    const { batch } = pack;
    const repacked: BatchRow = {
      ...batch,
      ...(size === null && { packageSize: null }),
      ...(size &&
        !batch.packageSize && {
          packageSize: readingOf(size.value, size.unitId),
        }),
      ...(portions !== undefined && { portionsPerTrackingUnit: portions }),
    };
    edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
      packageSize: repacked.packageSize,
      portionsPerTrackingUnit: repacked.portionsPerTrackingUnit,
      ...heldIn(repacked, pack.held),
    });
  }
  restack(edit, stackId, now, held.units);
}

/**
 * The packages once the stack is kept in another unit: `held` says what each
 * holds of it, and one it leaves out holds `factor` of it to one of the old. A
 * size or a portion count was of the unit that went.
 */
export function restatePackages(
  edit: RowEdit,
  stackId: string,
  {
    held: restated,
    factor: evenly,
    now,
  }: { held: ReadonlyMap<string, number>; factor: number; now: string },
): void {
  const stack = edit.read(PANTRY_ITEM_TABLE, stackId);
  if (!stack) return;
  const units = unitsReadIn(edit);
  for (const batch of activePackagesOf(edit, stackId)) {
    const was = packageOf(stack, batch, units).held;
    const held = snapStock(restated.get(batch.id) ?? was * evenly);
    const factor = was > 0 ? held / was : evenly;
    const cost = batch.unitPrice && moneyOf(batch.unitPrice.money);
    edit.patch(PANTRY_ITEM_BATCH_TABLE, batch.id, {
      packageSize: null,
      portionsPerTrackingUnit: null,
      remaining: null,
      quantity: { __typename: 'Quantity', value: held },
      unitPrice: cost && priceOf(cost, factor, stack.trackingUnit.id),
    });
  }
  restack(edit, stackId, now, units);
}
