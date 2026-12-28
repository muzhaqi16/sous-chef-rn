import { UnitType } from '#graphql/generated/schemaTypes';
import {
  figureIn,
  type UnitIndex,
  unitRef,
  unitsReadIn,
} from '#entities/unit/unitData';
import { quantityIn } from '#entities/unit/domain/conversion';
import type { RowRead } from '#replica/rowWrites';
import { statedFraction } from '#utils/formatQuantity';
import { stackAmountIn } from './domain/stackAmount';
import { stackMeasureOf } from './stackMeasure';
import type { StackStorage } from './domain/pantryItem';
import type { PantryItemFields } from './pantryRows.generated';
import { countOf, packageHeld, type PackagedStock } from './domain/packages';
import {
  amountLeftOf,
  fullPackagesAfter,
  heldAfterDraw,
  isLowOnStock,
  packagesStarted,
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
  const shownIn = units.get(amount.unit.id);
  return {
    __typename: 'DisplayAmount',
    value: amount.quantity,
    // As the server states it, by the same rule, until it answers.
    fraction: statedFraction(amount.quantity, shownIn?.isDisplayedAsFraction),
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
    isLowStock: isLowOnStock({
      heldQuantity,
      minQuantity: row.minQuantity?.value ?? null,
    }),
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
      ? Math.max(0, left + delta * perPackage)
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

/** A stack's figures moved by `delta` tracking units. */
export function bumpStockFields(
  row: StackRow,
  delta: number,
  now: string,
  units: UnitIndex,
  contents?: PackageContents,
): Partial<StackRow> {
  const inside = movedContents(row, delta, units, contents);
  const held = Math.max(0, row.heldQuantity.value + delta);
  return {
    quantity: {
      __typename: 'Quantity',
      // A draw from one purchase is counted by what is left of it, a part-used
      // weighed package whole; of several, only the server knows which it drew.
      value:
        delta < 0 && row.activeBatchCount <= 1 && isCounted(row, units)
          ? countOf({
              held,
              size: row.packageSize?.value ?? null,
              portions: row.portionsPerTrackingUnit,
            })
          : Math.max(0, row.quantity.value + delta),
    },
    ...inside,
    updatedAt: now,
    lastUsedAt: now,
    ...heldStockFields({ ...row, ...inside }, held, units),
  };
}

/**
 * Whether contents counted in a stack say by themselves what its packages hold:
 * the server recounts one purchase in place. Several need to be held to tell.
 */
const recountsInPlace = ({
  packageSize,
  trackingUnit,
  activeBatchCount,
}: StackRow): boolean =>
  packageSize !== null &&
  packageSize.unit.id !== trackingUnit.id &&
  activeBatchCount <= 1;

/** One purchase recounted: an open bag is the part of it left, by what is in it. */
function inPlace(
  { packageSize }: StackRow,
  counted: number,
  remaining: number,
): PackagesCounted {
  const held = snapStock(
    packageHeld({ size: packageSize?.value, remaining, otherwise: counted }),
  );
  return { held, fullPackages: Math.floor(held) };
}

/** What a count leaves a stack's packages holding, a part-used one as its part. */
export type PackagesCounted = Pick<PackagedStock, 'held' | 'fullPackages'>;

/**
 * A stack set to hold `held`, as a count or a stock check sets it: its
 * packages' contents moved to go with the count first, so its amount left
 * never reads the old contents, unless the write states what they hold.
 * `packages` is what they hold after, where the device can tell.
 */
export function heldStockAt(
  row: StackRow,
  held: number,
  units: UnitIndex,
  stated: {
    shown?: ShownAmount | undefined;
    remainingNetWeight?: number | undefined;
    packages?: PackagesCounted | null;
  } = {},
): Partial<StackRow> {
  const recounted =
    stated.packages ??
    (stated.remainingNetWeight !== undefined && recountsInPlace(row)
      ? inPlace(row, held, stated.remainingNetWeight)
      : null);
  const left = recounted?.held ?? held;
  const inside = {
    ...movedContents(row, left - row.heldQuantity.value, units),
    ...(stated.remainingNetWeight !== undefined && {
      remaining: remainingAt(row, stated.remainingNetWeight),
    }),
  };
  return {
    ...inside,
    quantity: { __typename: 'Quantity', value: held },
    ...heldStockFields(
      {
        ...row,
        ...inside,
        // Recounted, its whole packages are read off it, not moved with it.
        ...(recounted && {
          heldQuantity: figureIn(left, row.trackingUnit.id),
          stockBreakdown: {
            ...row.stockBreakdown,
            fullPackages: recounted.fullPackages,
          },
        }),
      },
      left,
      units,
      stated.shown,
    ),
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
  const left = snapStock(Math.max(0, held - drawn));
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
  const moved = { ...inside, updatedAt: now, lastUsedAt: now };
  // One batch (or stock held on the row) moves every figure exactly; with more,
  // only the total is known until the server says which package it drew.
  if (row.activeBatchCount <= 1 && held > 0) {
    const after = heldAfterDraw(row.heldQuantity.value, held, left);
    return {
      ...moved,
      // Portions keep exact fractions of a pack; a weighed package counts whole.
      quantity: {
        __typename: 'Quantity',
        value: portionUnit ? after : packagesStarted(after),
      },
      ...heldStockFields({ ...row, ...inside }, after, units),
    };
  }
  return {
    ...moved,
    amountLeft: readingOf(left, insideUnitId),
  };
}
