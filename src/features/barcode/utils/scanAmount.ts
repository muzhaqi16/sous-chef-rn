import {
  takesContents,
  type HeldUnit,
  type PackageContents,
  type PackageContentsValues,
} from '#domain/stockAmount';
import { readingOf, type ReadingSystem, type UnitType } from '#domain/measure';
import type { MeasuringUnit } from '#entities/unit/domain/conversion';
import { piecesHeld } from '#entities/unit/domain/piecesHeld';
import { pieceUnitIn } from '#entities/unit/domain/pieceUnit';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import type { ScanAmount } from '#features/barcode/types';
import {
  formatQuantityForInput,
  type QuantityDisplayOptions,
  unitLabel,
} from '#utils/formatQuantity';
import { parseFractionalInput } from '#utils/fractionUtils';
import { statedContents } from '#utils/packageContents';

/** What a pantry add from a scan records, as its fields hold it. */
export interface ScanAmountValues extends PackageContentsValues {
  quantityInput: string;
  /** The unit as its field shows it; `unitId` is the unit it names. */
  unitDisplay: string;
  unitId: string | null;
  /** The date the label states, as a date key; none leaves the server's estimate. */
  expiresOn: string | null;
}

export interface UnitChoice {
  id: string;
  symbol: string;
  type?: UnitType | null;
}

const AS_DECIMAL: QuantityDisplayOptions = { notation: 'decimal' };

/** A package of several pieces ("6 x 250mL"), counted as its pieces. */
export const isMultipack = (item: ScannedItem): boolean =>
  (item.packs?.count ?? 1) > 1;

/** What one package of the product counts as: six for a pack of six cans. */
export const piecesPerPackage = (item: ScannedItem | null): number =>
  item?.packs && isMultipack(item) ? item.packs.count : 1;

/**
 * The COUNT unit a scan is counted in: the pantry's counted stack of the item,
 * so a repeat scan joins it, else the container its label names (can, jar),
 * else a counted tracking unit (the API's), else the container households
 * count it in, which that unit reaches only for a sized pack, else a piece. A
 * product nobody knows is counted in pieces.
 */
export function packageUnitOf(
  item: ScannedItem | null,
  heldUnit: HeldUnit,
  units: readonly UnitChoice[],
): UnitChoice | null {
  if (!item) return pieceUnitIn(units) ?? null;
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
): Pick<ScanAmountValues, 'unitDisplay' | 'unitId' | 'unitType'> {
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
): ScanAmountValues {
  const size = packSizeOf(item, system);
  return {
    quantityInput: String(piecesPerPackage(item)),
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
 * which the API applies itself, so only one the user changed is sent. A
 * multipack's prefill is one piece's size, never the record's total, so it
 * always goes: as the label states it while unchanged.
 */
export function scanAmountOf(
  values: ScanAmountValues,
  prefilled: ScanAmountValues,
  units: ReadonlyMap<string, MeasuringUnit & { readonly symbol: string }>,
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
