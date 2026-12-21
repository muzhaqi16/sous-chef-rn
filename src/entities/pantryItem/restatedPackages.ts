import { figureIn, type UnitIndex, unitRef } from '#entities/unit/unitData';
import { quantityIn } from '#entities/unit/domain/conversion';
import { snapStock } from './domain/stockDisplay';
import type {
  PantryItemBatchFields,
  PantryItemFields,
} from './pantryRows.generated';
import { heldStockFields, readingOf, remainingAt } from './stockRows';

// What a new package size or portion count does to a stack's figures, by the
// server's rules, until its own row replaces them.

type StackRow = PantryItemFields;
type BatchRow = PantryItemBatchFields;

/** What one package holds. */
export interface Size {
  value: number;
  unitId: string;
}

/** A package's size as a stack's row states it. */
export const packageSizeAt = ({
  value,
  unitId,
}: Size): NonNullable<StackRow['packageSize']> => ({
  ...readingOf(value, unitId),
  unit: unitRef(unitId),
});

const withInside = (
  row: StackRow,
  inside: Partial<StackRow>,
  units: UnitIndex,
): Partial<StackRow> => ({
  ...inside,
  ...heldStockFields({ ...row, ...inside }, row.heldQuantity.value, units),
});

/**
 * A stack whose new stock comes in packages of `size`. What it holds keeps its
 * own size: another unit only restates it, and a first size weighs it. Null
 * where the units do not convert, or the size is in the stack's own unit.
 */
export function resizedStock(
  row: StackRow,
  size: Size | null,
  units: UnitIndex,
): Partial<StackRow> | null {
  if (!size) {
    return withInside(row, { packageSize: null, remaining: null }, units);
  }
  if (size.unitId === row.trackingUnit.id) return null;
  const left =
    row.packageSize && row.remaining
      ? quantityIn(
          { quantity: row.remaining.value, unitId: row.packageSize.unit.id },
          size.unitId,
          units,
        )
      : row.heldQuantity.value * size.value;
  if (left === null) return null;
  return withInside(
    row,
    {
      packageSize: packageSizeAt(size),
      remaining: readingOf(snapStock(left), size.unitId),
    },
    units,
  );
}

/** A stack used by the portions its packages divide into: 12 slices a loaf. */
export const portionedStock = (
  row: StackRow,
  { value, unitId }: Size,
  units: UnitIndex,
): Partial<StackRow> =>
  withInside(
    row,
    {
      portionUnitId: unitId,
      portionUnit: unitRef(unitId),
      portionsPerTrackingUnit: value,
      remainingPortions: figureIn(
        snapStock(row.heldQuantity.value * value),
        unitId,
      ),
    },
    units,
  );

/** One batch's package corrected, and its stack's contents moved with it. */
export interface CorrectedPackage {
  batch: Partial<BatchRow>;
  stack: Partial<StackRow>;
}

/**
 * A batch whose package truly holds `size`: the same fraction of it remains, so
 * 16 of 32 oz corrected to 22 is 11. Null where nothing weighs the batch, or
 * its unit does not convert to the stack's.
 */
export function correctedSize(
  stack: StackRow,
  batch: BatchRow,
  { value, unitId }: Size,
  units: UnitIndex,
): CorrectedPackage | null {
  const weighedIn = stack.packageSize?.unit.id;
  const was = batch.packageSize?.value ?? stack.packageSize?.value;
  const size =
    weighedIn && quantityIn({ quantity: value, unitId }, weighedIn, units);
  if (!weighedIn || !size || !was || !batch.remaining) return null;
  const left = snapStock((batch.remaining.value * size) / was);
  const held = stack.remaining?.value;
  return {
    batch: {
      packageSize: readingOf(size, weighedIn),
      remaining: readingOf(left, weighedIn),
    },
    stack: withInside(
      stack,
      {
        remaining: remainingAt(
          stack,
          held === undefined
            ? null
            : snapStock(held + left - batch.remaining.value),
        ),
      },
      units,
    ),
  };
}

/** A batch whose package truly divides into `perPackage` portions. */
export function correctedPortions(
  stack: StackRow,
  batch: BatchRow,
  perPackage: number,
  units: UnitIndex,
): CorrectedPackage {
  const { remainingPortions } = stack;
  const was = batch.portionsPerTrackingUnit ?? stack.portionsPerTrackingUnit;
  // A weighed batch holds the part of a package its weight says.
  const held =
    batch.remaining && batch.packageSize?.value
      ? batch.remaining.value / batch.packageSize.value
      : batch.quantity.value;
  return {
    batch: { portionsPerTrackingUnit: perPackage },
    stack: withInside(
      stack,
      remainingPortions && was !== null
        ? {
            remainingPortions: {
              ...remainingPortions,
              value: snapStock(
                remainingPortions.value + held * (perPackage - was),
              ),
            },
          }
        : {},
      units,
    ),
  };
}
