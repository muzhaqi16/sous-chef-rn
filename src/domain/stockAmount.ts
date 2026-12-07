import type { UnitType } from '#domain/measure';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import { parseStoredQuantityText } from '#utils/formatQuantity';

/** One package's net content: 500 g. */
export interface PackageSize {
  readonly netWeight: number;
  readonly netWeightUnitId: string;
}

/**
 * How an item is portioned: a count's portions per tracking unit (10 cans to
 * the case), or a density for converting between weight and volume.
 */
export interface MeasurementProfile {
  readonly densityOverride?: number | null;
  readonly portionUnitId?: string | null;
  readonly portionsPerTrackingUnit?: number | null;
  readonly wholePortionsOnly?: boolean | null;
}

/**
 * What a create, a restock or a move records, as stated: an amount in a unit
 * (500 g, 2 pieces), or a count of packages (2 packs of 500 g). The API owns
 * the package arithmetic.
 */
export type StockAmount =
  | {
      readonly measured: {
        /** A number, or text such as "1 1/2". */
        readonly quantity: number | string;
        readonly unitId?: string | null;
      };
      readonly packages?: never;
    }
  | {
      readonly packages: {
        readonly count: number;
        readonly size?: PackageSize | null;
        /** The COUNT unit packages are counted in. */
        readonly unitId?: string | null;
      };
      readonly measured?: never;
    };

/**
 * A quantity as an input states it: a number, or text such as "1 1/2", read
 * as the API reads it. Null for text that reads as no number.
 */
export const flexibleQuantityValue = (
  quantity: number | string,
): number | null =>
  typeof quantity === 'number' ? quantity : parseStoredQuantityText(quantity);

interface StockAmountOptions {
  /** Records `quantity` as that many whole packages, not an amount in a unit. */
  asPackages?: boolean;
  /** One package's net content; omitted, the API's own size for the item. */
  packageSize?: PackageSize | null;
  /**
   * The unit `quantity` is in: a measured amount's, or the COUNT unit packages
   * are counted in. Omitted, the write's default unit.
   */
  unitId?: string | null;
}

/**
 * The `amount` a create, a restock or a move records, as stated: the API owns
 * the package arithmetic. When an amount is packages is each caller's rule.
 */
export function stockAmountOf(
  quantity: number,
  { asPackages = false, packageSize, unitId }: StockAmountOptions = {},
): StockAmount {
  if (asPackages) {
    return {
      packages: {
        count: quantity,
        ...(packageSize ? { size: packageSize } : {}),
        ...(unitId == null ? {} : { unitId }),
      },
    };
  }
  return { measured: unitId == null ? { quantity } : { quantity, unitId } };
}

/** What one package holds, as a person states it: 5 lb, or 10 can. */
export interface PackageContents {
  amount: number;
  unitId: string;
  /** Null for a unit whose kind is not known, which reads as a measure. */
  unitType: UnitType | null;
}

/** Whether what a person counts in this unit can hold something: a measure cannot. */
export const takesContents = (unitType: UnitType | null): boolean =>
  unitType === null || unitType === 'COUNT';

/** The form fields that state one package's contents; `unitType` is the count's. */
export interface PackageContentsValues {
  unitType: UnitType | null;
  sizeInput: string;
  /** The unit as its field shows it; `sizeUnitId` is the unit picked. */
  sizeUnitDisplay: string;
  sizeUnitId: string | null;
  sizeUnitType: UnitType | null;
}

/** Whether a form states what a package holds. */
export const statesContents = ({
  unitType,
  sizeInput,
}: PackageContentsValues): boolean =>
  takesContents(unitType) && !!sizeInput.trim();

/** What a form states one package holds; null when it states nothing. */
export function statedContents(
  values: PackageContentsValues,
): PackageContents | null {
  if (!statesContents(values) || !values.sizeUnitId) return null;
  return {
    amount: parseDecimalInput(values.sizeInput),
    unitId: values.sizeUnitId,
    unitType: values.sizeUnitType,
  };
}

/**
 * What a write states for one package's contents. A measure is its size; a
 * count is a portion definition, which the server keeps for stock added later.
 * Whether a portion may be split stays the server's, seeded from the item.
 */
export function contentsOf(contents: PackageContents | null): {
  packageSize: PackageSize | null;
  measurementProfile?: MeasurementProfile;
} {
  if (!contents) return { packageSize: null };
  if (contents.unitType === 'COUNT') {
    return {
      packageSize: null,
      measurementProfile: {
        portionUnitId: contents.unitId,
        portionsPerTrackingUnit: contents.amount,
      },
    };
  }
  return {
    packageSize: {
      netWeight: contents.amount,
      netWeightUnitId: contents.unitId,
    },
  };
}

/** What a restock states for one package; `packageSize` makes it a count of packages. */
export interface RestockContents {
  packageSize: PackageSize | null;
  measurementProfile?: MeasurementProfile;
  packagePortions?: number;
}

/**
 * As `contentsOf`, except that a count in the portion unit the stack already
 * uses describes this batch alone, and leaves the stack's definition as it is.
 */
export function restockContentsOf(
  contents: PackageContents,
  portionUnitId: string | null,
): RestockContents {
  return contents.unitType === 'COUNT' && contents.unitId === portionUnitId
    ? { packageSize: null, packagePortions: contents.amount }
    : contentsOf(contents);
}

/** The unit of the stack the pantry already holds of a product. */
export type HeldUnit = { id: string; type: UnitType } | null;

interface BoughtOptions {
  /** Null or omitted when the pantry holds none, or the cache cannot say. */
  heldUnit?: HeldUnit;
  /** One package's net content, when the user or the record states it. */
  packageSize?: PackageSize | null;
  /** The COUNT unit the buyer counted in, when they named one. */
  unitId?: string | null;
}

/**
 * `count` of a product bought. Never an amount in the unit the write defaults
 * to: that is the held stack's, so 1 lands as 1 mL of milk. A counted stack
 * counts one in its own unit; any other is packages, in the buyer's unit, for
 * the API to size or restate.
 */
export function boughtAmountOf(
  count: number,
  { heldUnit, packageSize, unitId }: BoughtOptions = {},
): StockAmount {
  if (heldUnit?.type === 'COUNT') {
    return packageSize || (unitId != null && unitId !== heldUnit.id)
      ? stockAmountOf(count, { asPackages: true, packageSize, unitId })
      : stockAmountOf(count, { unitId: heldUnit.id });
  }
  // A stack held by weight refuses a package unit: count × size is what lands.
  return stockAmountOf(count, {
    asPackages: true,
    packageSize,
    unitId: packageSize ? null : unitId,
  });
}

/**
 * The row's amount until the server answers: what was stated. Only the server
 * sizes packages of a weighed stack (`packagesNeedSizing`), so their row shows
 * the count, never the line's requested amount as if it were the weight.
 */
export function localQuantity(amount: StockAmount): number | null {
  return amount.measured
    ? flexibleQuantityValue(amount.measured.quantity)
    : amount.packages.count;
}

/**
 * Whether the server, not the device, turns these packages into the stack's
 * amount: packages in no counted unit, landing on a line that is not counted.
 */
export const packagesNeedSizing = (
  amount: StockAmount,
  line: { unit?: { type: UnitType } | null },
): boolean =>
  !!amount.packages && !amount.packages.unitId && line.unit?.type !== 'COUNT';
