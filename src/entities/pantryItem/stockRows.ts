import { UnitType } from '#graphql/generated/schemaTypes';
import {
  figureIn,
  type UnitIndex,
  unitRef,
  unitsReadIn,
} from '#entities/unit/unitData';
import { isSameQuantity } from '#domain/quantityText';
import { quantityIn } from '#entities/unit/domain/conversion';
import type { RowRead } from '#replica/rowWrites';
import { statedFraction } from '#utils/formatQuantity';
import { stackAmountIn } from './domain/stackAmount';
import { stackMeasureOf } from './stackMeasure';
import type { StackStorage } from './domain/pantryItem';
import type { PantryItemFields } from './pantryRows.generated';
import { countOf } from './domain/packages';
import {
  amountLeftOf,
  fullPackagesAfter,
  hasRunOut,
  heldAfterDraw,
  packagesStarted,
  settledStock,
  shownStock,
  snapStock,
} from './domain/stockDisplay';

// A stack's figures as a write moves them on its row, by the server's
// `stockDisplay` rules, until the server's own row replaces them.

type StackRow = PantryItemFields;
type ShownAmount = StackRow['displayAmount'];
type AmountLeft = StackRow['amountLeft'];

/** How cold a stack's row says it is kept. */
export const storageOf = ({
  storageState,
  storageLocation,
  item,
}: Pick<StackRow, 'storageState' | 'storageLocation'> & {
  item: Pick<StackRow['item'], 'storageState'>;
}): StackStorage => ({
  storageState,
  storageLocationType: storageLocation?.type ?? null,
  itemStorageState: item.storageState,
});

/** Portions left at `left`, in the portion unit the row counts them in. */
function portionsAt(
  row: StackRow,
  left: number | null,
): StackRow['remainingPortions'] {
  const unitId = row.remainingPortions?.unitId ?? row.portionUnit?.id;
  return left !== null && unitId ? figureIn(left, unitId) : null;
}

/**
 * The units a stack's row names, and any other `stated` in a write, as the
 * write reads them over the rows.
 */
export const stackUnitsIn = (
  read: Pick<RowRead, 'select'>,
  row: StackRow,
  stated: readonly string[] = [],
): UnitIndex =>
  unitsReadIn(
    read,
    [
      ...stated.map(id => ({ id })),
      row.trackingUnit,
      row.displayUnit,
      row.consumeUnit,
      row.portionUnit,
      row.packageSize?.unit,
      row.displayAmount.unit,
    ].flatMap(unit => (unit ? [unit.id] : [])),
  );

/** `amountLeft` before the server states it, the same in both systems: only it converts. */
export function readingOf(quantity: number, unitId: string): AmountLeft {
  const reading: AmountLeft['metric'] = {
    __typename: 'QuantityReading',
    value: quantity,
    unitId,
  };
  return {
    __typename: 'Quantity',
    value: quantity,
    unitId,
    metric: reading,
    imperial: reading,
  };
}

/** `heldQuantity` as the server will show it, in the stack's display unit where it can. */
function shownAmount(
  row: StackRow,
  heldQuantity: number,
  units: UnitIndex,
): ShownAmount {
  const tracking = units.get(row.trackingUnit.id) ?? {
    id: row.trackingUnit.id,
    symbol: '',
  };
  const display = row.displayUnit && units.get(row.displayUnit.id);
  const amount = shownStock(heldQuantity, tracking, display);
  return {
    __typename: 'DisplayAmount',
    value: amount.quantity,
    // The server states one for a dozen alone: its own unit shows a number.
    fraction:
      amount.unit.id === tracking.id ? null : statedFraction(amount.quantity),
    unit: unitRef(amount.unit.id),
  };
}

const heldInside = (
  left: number | null | undefined,
  unit: string | null | undefined,
) => (left != null && unit ? { left, unit } : null);

/** The net weight its packages hold, in its package size's unit, as its row reads it. */
export function remainingAt(
  row: StackRow,
  left: number | null,
): StackRow['remaining'] {
  const unitId = row.packageSize?.unit.id ?? row.remaining?.unitId;
  return left !== null && unitId ? readingOf(left, unitId) : null;
}

/**
 * A stack's `heldQuantity` moved to `heldQuantity`, with `displayAmount`,
 * `stockBreakdown` and `amountLeft` by the server's rules. `shown` states the
 * display itself, for an amount given in a unit the stack shows in. `row` is
 * the stack as it is before the move, its contents (net weight, portions) as
 * they are after it; `units` the units it names.
 */
export function heldStockFields(
  row: StackRow,
  heldQuantity: number,
  units: UnitIndex,
  shown?: ShownAmount,
): Partial<StackRow> {
  const tracking = units.get(row.trackingUnit.id);
  const displayAmount = shown ?? shownAmount(row, heldQuantity, units);
  const fullPackages = fullPackagesAfter(
    row.stockBreakdown.fullPackages,
    row.heldQuantity.value,
    heldQuantity,
  );
  const left = amountLeftOf({
    held: heldQuantity,
    fullPackages,
    shown: { quantity: displayAmount.value, unit: displayAmount.unit.id },
    trackingType: tracking?.type ?? UnitType.Count,
    commonFractions: tracking?.commonFractions ?? null,
    portions: heldInside(row.remainingPortions?.value, row.portionUnit?.id),
    netWeight: heldInside(row.remaining?.value, row.packageSize?.unit.id),
  });
  return {
    heldQuantity: figureIn(heldQuantity, row.trackingUnit.id),
    displayAmount,
    ...(fullPackages != null && {
      stockBreakdown: { __typename: 'StockBreakdown', fullPackages },
    }),
    amountLeft: readingOf(left.quantity, left.unit),
  };
}

/** Whether a stack counts packages or pieces, not a weight or a volume. */
const isCounted = (row: StackRow, units: UnitIndex): boolean =>
  units.get(row.trackingUnit.id)?.type === UnitType.Count;

/** What a counted package holds, as a restock states it. */
export type PackageContents = {
  size?: { netWeight: number; netWeightUnitId: string } | null;
  portions?: number | null;
};

/**
 * What a counted stack's packages hold, moved by `delta` packages as the API
 * moves it on a count: by the stack's own figures, or a counted package's.
 */
function movedContents(
  row: StackRow,
  delta: number,
  units: UnitIndex,
  contents?: PackageContents,
): Pick<StackRow, 'remainingPortions' | 'remaining'> {
  const counted = isCounted(row, units);
  const moved = (left: number | null, perPackage: number | null | undefined) =>
    counted && left != null && perPackage != null
      ? settledStock(Math.max(0, left + delta * perPackage), perPackage)
      : left;
  return {
    remainingPortions: portionsAt(
      row,
      moved(
        row.remainingPortions?.value ?? null,
        contents?.portions ?? row.portionsPerTrackingUnit,
      ),
    ),
    remaining:
      contents?.size &&
      contents.size.netWeightUnitId !== row.packageSize?.unit.id
        ? null
        : remainingAt(
            row,
            moved(
              row.remaining?.value ?? null,
              contents?.size?.netWeight ?? row.packageSize?.value,
            ),
          ),
  };
}

/**
 * A stack's `updatedAt` once it holds `held`: it moves only as the stack runs
 * out or comes back. Until the server makes the package of stock added here,
 * it is the day that stock came (`stockDaysOf`).
 */
export const turnedAt = (
  { heldQuantity }: Pick<StackRow, 'heldQuantity'>,
  held: number,
  now: string,
): Pick<Partial<StackRow>, 'updatedAt'> =>
  hasRunOut({ heldQuantity: heldQuantity.value }) ===
  hasRunOut({ heldQuantity: held })
    ? {}
    : { updatedAt: now };

/**
 * A stack's figures moved by `delta` tracking units, in packages of its default
 * size, or of `contents`: stock that arrives, or whose package is not known.
 */
export function bumpStockFields(
  row: StackRow,
  delta: number,
  now: string,
  units: UnitIndex,
  contents?: PackageContents,
): Partial<StackRow> {
  const inside = movedContents(row, delta, units, contents);
  const held = settledStock(Math.max(0, row.heldQuantity.value + delta));
  const isDraw = delta < 0;
  const counted = (amount: number) =>
    isCounted(row, units)
      ? countOf({
          held: amount,
          size: contents?.size?.netWeight ?? row.packageSize?.value ?? null,
          portions: contents?.portions ?? row.portionsPerTrackingUnit,
        })
      : amount;
  return {
    quantity: {
      __typename: 'Quantity',
      // What came in, or is left of one purchase, counts a part-used weighed
      // package whole; of several, only the server knows which was drawn.
      value:
        isDraw && row.activeBatchCount <= 1
          ? counted(held)
          : settledStock(
              Math.max(
                0,
                row.quantity.value + (isDraw ? delta : counted(delta)),
              ),
            ),
    },
    ...inside,
    ...turnedAt(row, held, now),
    ...(isDraw && { lastUsedAt: now }),
    ...heldStockFields({ ...row, ...inside }, held, units),
  };
}

/**
 * A use stated in what a package holds (250 g of a 500 g bag), taken from its
 * contents. Null for an amount in the stack's own kind of unit, which moves its
 * count; for one only the food could convert; and for a stack counted by
 * weight, which has no package to open.
 */
export function drawInsideFields(
  row: StackRow,
  amount: number,
  unitId: string,
  now: string,
  units: UnitIndex,
): Partial<StackRow> | null {
  const portionUnit = row.portionUnit;
  const held = portionUnit
    ? row.remainingPortions?.value ?? null
    : row.remaining?.value ?? null;
  const insideUnitId = (portionUnit ?? row.packageSize?.unit)?.id;
  const stated = { quantity: amount, unitId };
  if (
    held == null ||
    !insideUnitId ||
    !isCounted(row, units) ||
    quantityIn(stated, row.trackingUnit.id, units) !== null
  ) {
    return null;
  }
  const drawn = stackAmountIn(stated, insideUnitId, stackMeasureOf(row), units);
  if (drawn === null) return null;
  const each = portionUnit
    ? row.portionsPerTrackingUnit
    : row.packageSize?.value;
  const left = snapStock(
    settledStock(Math.max(0, held - drawn), each ?? undefined),
  );
  // A package cut into portions weighs less by the same share.
  const weighed = portionUnit && held > 0 ? row.remaining?.value : undefined;
  const inside = portionUnit
    ? {
        remainingPortions: figureIn(left, portionUnit.id),
        ...(weighed !== undefined && {
          remaining: remainingAt(row, snapStock((weighed * left) / held)),
        }),
      }
    : { remaining: remainingAt(row, left) };
  const moved = { ...inside, lastUsedAt: now };
  // Packages that hold the same move every figure exactly, whichever is drawn;
  // of ones that differ, only the total is known until the server says which.
  const { quantity, heldQuantity, stockBreakdown } = row;
  const holdTheSame =
    row.activeBatchCount <= 1 ||
    (!!each && isSameQuantity(heldQuantity.value * each, held));
  if (holdTheSame && held > 0) {
    const after = heldAfterDraw(heldQuantity.value, held, left);
    // Portions keep exact fractions of a pack. A part-used weighed package
    // counts whole, and none is used up while the unopened ones stand.
    const started =
      after > stockBreakdown.fullPackages
        ? quantity.value
        : packagesStarted(after);
    return {
      ...moved,
      ...turnedAt(row, after, now),
      quantity: {
        __typename: 'Quantity',
        value: portionUnit ? after : started,
      },
      ...heldStockFields({ ...row, ...inside }, after, units),
    };
  }
  return {
    ...moved,
    amountLeft: readingOf(left, insideUnitId),
  };
}
