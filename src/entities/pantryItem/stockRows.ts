import { UnitType } from '#graphql/generated/schemaTypes';
import {
  figureIn,
  type UnitIndex,
  unitRef,
  unitsReadIn,
} from '#entities/unit/unitData';
import type { RowRead } from '#replica/rowWrites';
import {
  resolveQuantityNotation,
  statedAmount,
  unitLabel,
} from '#utils/formatQuantity';
import type { Measure } from '#domain/measure';
import type { PantryItemFields } from './pantryRows.generated';
import {
  amountLeftOf,
  fullPackagesAfter,
  heldAfterDraw,
  isLowOnStock,
  packagesStarted,
  shownStock,
} from './domain/stockDisplay';

// A stack's figures as a write moves them on its row, by the server's
// `stockDisplay` rules, until the server's own row replaces them.

type StackRow = PantryItemFields;
type ShownAmount = StackRow['displayAmount'];
type AmountLeft = StackRow['amountLeft'];

/** Portions left at `left`, in the portion unit the row counts them in. */
function portionsAt(
  row: StackRow,
  left: number | null,
): StackRow['remainingPortions'] {
  const unitId = row.remainingPortions?.unitId ?? row.portionUnit?.id;
  return left !== null && unitId ? figureIn(left, unitId) : null;
}

/** A unit as a reading states it, as the reference data holds it. */
interface ReadingUnit {
  symbol: string;
  localizedSymbolForms: { one: string; other: string };
  type: UnitType;
  isDisplayedAsFraction: boolean;
}

/** The units a stack's row names, as a write reads them over the rows. */
export const stackUnitsIn = (
  read: Pick<RowRead, 'select'>,
  row: StackRow,
): UnitIndex =>
  unitsReadIn(
    read,
    [
      row.trackingUnit,
      row.displayUnit,
      row.consumeUnit,
      row.portionUnit,
      row.packageSize?.unit,
      row.displayAmount.unit,
    ].flatMap(unit => (unit ? [unit.id] : [])),
  );

/** `amountLeft` before the server states it, the same in both systems: only it converts. */
export function readingOf(
  unit: ReadingUnit | undefined,
  quantity: number,
  unitId: string,
): AmountLeft {
  const isDisplayedAsFraction = unit?.isDisplayedAsFraction ?? false;
  const reading: AmountLeft['metric'] = {
    __typename: 'QuantityReading',
    value: quantity,
    unitId,
    symbol: unit?.symbol ?? '',
    localizedSymbol: unitLabel(unit, {
      quantity,
      notation: resolveQuantityNotation(isDisplayedAsFraction),
    }),
    isDisplayedAsFraction,
    type: unit?.type ?? UnitType.Count,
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
    ...statedAmount(
      amount.quantity,
      amount.unit,
      shownIn?.isDisplayedAsFraction,
    ),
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
  units: UnitIndex,
): StackRow['remaining'] {
  const unitId = row.packageSize?.unit.id ?? row.remaining?.unitId;
  return left !== null && unitId
    ? readingOf(units.get(unitId), left, unitId)
    : null;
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
    amountLeft: readingOf(units.get(left.unit), left.quantity, left.unit),
  };
}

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
  const counted = units.get(row.trackingUnit.id)?.type === UnitType.Count;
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
            units,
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
  return {
    quantity: {
      __typename: 'Quantity',
      value: Math.max(0, row.quantity.value + delta),
    },
    ...inside,
    updatedAt: now,
    lastUsedAt: now,
    ...heldStockFields(
      { ...row, ...inside },
      Math.max(0, row.heldQuantity.value + delta),
      units,
    ),
  };
}

/**
 * A stack set to hold `held`, as a count or a stock check sets it: its
 * packages' contents moved to go with the count first, so its amount left
 * never reads the old contents, unless the write states what they hold.
 */
export function heldStockAt(
  row: StackRow,
  held: number,
  units: UnitIndex,
  stated: { shown?: ShownAmount; remainingNetWeight?: number } = {},
): Partial<StackRow> {
  const inside = {
    ...movedContents(row, held - row.heldQuantity.value, units),
    ...(stated.remainingNetWeight !== undefined && {
      remaining: remainingAt(row, stated.remainingNetWeight, units),
    }),
  };
  return {
    ...inside,
    quantity: { __typename: 'Quantity', value: held },
    ...heldStockFields({ ...row, ...inside }, held, units, stated.shown),
  };
}

/**
 * A use stated in what a package holds, by subtraction in the same unit. Null
 * for any other unit, which waits for the server; and for a stack counted by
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
  const statedInside = unitId === (portionUnit ?? row.packageSize?.unit)?.id;
  const counted = units.get(row.trackingUnit.id)?.type === UnitType.Count;
  if (held == null || !statedInside || !counted) {
    return null;
  }
  const left = Math.max(0, held - amount);
  const inside = portionUnit
    ? { remainingPortions: figureIn(left, portionUnit.id) }
    : { remaining: remainingAt(row, left, units) };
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
    amountLeft: readingOf(units.get(unitId), left, unitId),
  };
}

type QuantityRow = PantryItemFields['amountLeft'];

const toReading = ({
  isDisplayedAsFraction,
  ...reading
}: QuantityRow['metric']) => ({
  ...reading,
  isDisplayedAsFraction,
});

/** An amount a row holds in both unit systems, as the app reads it. */
export const toMeasure = ({
  value,
  unitId,
  metric,
  imperial,
}: QuantityRow): Measure => ({
  value,
  unitId,
  metric: toReading(metric),
  imperial: toReading(imperial),
});
