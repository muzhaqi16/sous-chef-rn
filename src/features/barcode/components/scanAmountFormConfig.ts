import { object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { quantityRule } from '#utils/validation/common';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  formatQuantityForInput,
  type QuantityDisplayOptions,
  unitLabel,
} from '#utils/formatQuantity';
import {
  takesContents,
  type HeldUnit,
  type PackageContents,
  type PackageContentsValues,
} from '#domain/stockAmount';
import { statedContents } from '#utils/packageContents';
import type { ScanAmount } from '#features/barcode/types';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import { piecesHeld } from '#entities/unit/domain/piecesHeld';
import { pieceUnitIn } from '#entities/unit/domain/pieceUnit';
import type { UnitIndex } from '#entities/unit/unitData';
import { readingOf, type ReadingSystem, type UnitType } from '#domain/measure';
import {
  isPickedWhenSized,
  isWholeWhenSized,
  packageContentsFields,
} from '#features/pantry/ui/packageContentsRules';

const t = translateIn('barcode');
const tPantry = translateIn('pantry');

export interface ScanAmountFormValues extends PackageContentsValues {
  quantityInput: string;
  /** The unit as its field shows it; `unitId` is the unit it names. */
  unitDisplay: string;
  unitId: string | null;
  /** The date the label states, as a date key; none leaves the server's estimate. */
  expiresOn: string | null;
}

interface UnitChoice {
  id: string;
  symbol: string;
  type?: UnitType | null;
}

const AS_DECIMAL: QuantityDisplayOptions = { notation: 'decimal' };

export const scanAmountSchema: ObjectSchema<ScanAmountFormValues> = object({
  quantityInput: quantityRule(() => t('barcode.amount.quantityInvalid')).test(
    'whole-packages',
    () => tPantry('packageSize.wholePackages'),
    (value, context: { parent: ScanAmountFormValues }) =>
      isWholeWhenSized(
        value,
        context.parent.unitType,
        context.parent.sizeInput,
      ),
  ),
  unitDisplay: string().defined(),
  // The amount is recorded in a unit's id: the one picked, or the one typed text
  // names, adopted before the form validates (`useResolveUnit`).
  unitId: string()
    .nullable()
    .defined()
    .test(
      'unit-picked',
      () => t('barcode.amount.unitRequired'),
      value => !!value,
    ),
  // Any unit type, as the size's unit takes.
  unitType: packageContentsFields.sizeUnitType,
  ...packageContentsFields,
  sizeUnitId: string()
    .nullable()
    .defined()
    .test(
      'size-unit-picked',
      () => tPantry('packageSize.unitRequired'),
      (value, context: { parent: ScanAmountFormValues }) =>
        isPickedWhenSized(
          value,
          context.parent.unitType,
          context.parent.sizeInput,
        ),
    ),
  expiresOn: string().nullable().defined(),
});

/** A package of several pieces ("6 x 250mL"), counted as its pieces. */
export const isMultipack = (item: ScannedItem): boolean =>
  (item.packs?.count ?? 1) > 1;

/**
 * The COUNT unit a scan is counted in: the pantry's counted stack of the item,
 * so a repeat scan joins it, else the container its label names (can, jar),
 * else a counted tracking unit (the API's), else the container households
 * count it in, which that unit reaches only for a sized pack, else a piece.
 */
export function packageUnitOf(
  item: ScannedItem,
  heldUnit: HeldUnit,
  units: readonly UnitChoice[],
): UnitChoice | null {
  const { trackingUnit } = item;
  if (heldUnit?.type === 'COUNT') {
    const held =
      trackingUnit?.id === heldUnit.id
        ? trackingUnit
        : units.find(unit => unit.id === heldUnit.id);
    if (held) return held;
  }
  const container = item.packs?.container;
  if (container) return { ...container, type: 'COUNT' };
  if (trackingUnit?.type === 'COUNT') return trackingUnit;
  const learned = item.suggestedPackageUnit;
  if (learned) return { ...learned, type: 'COUNT' };
  return pieceUnitIn(units) ?? null;
}

/** The scanned pack's size as the user's unit system reads it, with its unit's id for the size field. */
const readingOfSize = (
  size: NonNullable<ScannedItem['packageSize']>,
  system: ReadingSystem,
) => {
  const { value, unitId, symbol } = readingOf(size, system);
  return { value, unit: { id: unitId, symbol } };
};

function packSizeOf(item: ScannedItem, system: ReadingSystem) {
  // A multipack's size is one piece's: the package's total is count × each.
  if (item.packs && isMultipack(item)) {
    return readingOfSize(item.packs.each, system);
  }
  if (item.packageSize) return readingOfSize(item.packageSize, system);
  return item.netWeightKind === 'PACKAGE' &&
    item.netWeight != null &&
    item.displayUnit
    ? { value: item.netWeight, unit: item.displayUnit }
    : null;
}

/** The package unit as the form holds it; with none, the field is the user's. */
export function packageUnitFields(
  packageUnit: UnitChoice | null,
): Pick<ScanAmountFormValues, 'unitDisplay' | 'unitId' | 'unitType'> {
  return {
    unitDisplay: unitLabel(packageUnit),
    unitId: packageUnit?.id ?? null,
    unitType: packageUnit ? 'COUNT' : null,
  };
}

/**
 * One package of the product, in its package unit, holding the pack's size; a
 * multipack as its pieces ("6 can · 250 ml each").
 */
export function scanAmountDefaults(
  item: ScannedItem,
  packageUnit: UnitChoice | null,
  system: ReadingSystem,
): ScanAmountFormValues {
  const size = packSizeOf(item, system);
  return {
    quantityInput: String(
      item.packs && isMultipack(item) ? item.packs.count : 1,
    ),
    ...packageUnitFields(packageUnit),
    sizeInput: size ? formatQuantityForInput(size.value, AS_DECIMAL) : '',
    sizeUnitDisplay: unitLabel(size?.unit),
    sizeUnitId: size?.unit.id ?? null,
    sizeUnitType: null,
    expiresOn: null,
  };
}

/**
 * One piece of a multipack as its label states it (250 mL), not as a reading
 * shows it: a reading is rounded for display (250 mL reads 1 cup). Null for a
 * single package.
 */
export function labelPieceOf(item: ScannedItem): PackageContents | null {
  if (!item.packs || !isMultipack(item)) return null;
  const { each } = item.packs;
  return {
    amount: each.value,
    unitId: each.unitId,
    unitType: each.metric.type ?? null,
  };
}

/**
 * What a valid form records. The unit decides what it is: a measure is an
 * amount, and so are a part of a count and packs of the unit counted in; any
 * other whole count is packages. A size still as prefilled is the record's,
 * which the API applies itself, so only one the user changed is sent. A multipack's prefill is one piece's size, never the
 * record's total, so it always goes: as the label states it while unchanged.
 */
export function scanAmountOf(
  values: ScanAmountFormValues,
  prefilled: ScanAmountFormValues,
  units: UnitIndex,
  { labelPiece = null }: { labelPiece?: PackageContents | null } = {},
): ScanAmount | null {
  const quantity = parseFractionalInput(values.quantityInput);
  const { unitId } = values;
  if (quantity === null || !unitId) return null;
  if (!takesContents(values.unitType) || !Number.isInteger(quantity)) {
    return { packaged: false, quantity, unitId };
  }
  const sizeChanged =
    values.sizeInput !== prefilled.sizeInput ||
    values.sizeUnitId !== prefilled.sizeUnitId;
  const contents = sizeChanged ? statedContents(values) : labelPiece;
  const pack = contents && piecesHeld(contents, unitId, units);
  return pack
    ? { packaged: false, quantity: quantity * pack.quantity, unitId }
    : { packaged: true, count: quantity, unitId, contents };
}
