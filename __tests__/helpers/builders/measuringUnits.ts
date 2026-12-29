import type { Unit } from '#domain/reference';
import type { MeasuringUnit } from '#entities/unit/domain/conversion';

/**
 * Units by what says how they compare, with the factors the API states: a
 * unit's id is its symbol.
 */
const measure = (
  id: string,
  type: MeasuringUnit['type'],
  baseUnitId: string | null,
  conversionFactor: number,
  isDisplayedAsFraction = false,
): MeasuringUnit => ({
  id,
  type,
  baseUnitId,
  conversionFactor,
  isDisplayedAsFraction,
  hasStandardCountFactor: false,
});

export const GRAM = measure('g', 'WEIGHT', null, 1);
export const KILOGRAM = measure('kg', 'WEIGHT', 'g', 1000);
export const OUNCE = measure('oz', 'WEIGHT', 'g', 28.349523125);
export const POUND = measure('lb', 'WEIGHT', 'g', 453.59237);
export const CUP = measure('cup', 'VOLUME', 'mL', 236.5882365, true);
export const TABLESPOON = measure('tbsp', 'VOLUME', 'mL', 14.78676478125, true);
export const TEASPOON = measure('tsp', 'VOLUME', 'mL', 4.92892159375, true);
export const CAN = measure('can', 'COUNT', 'pc', 1);
export const PIECE: MeasuringUnit = {
  ...measure('pc', 'COUNT', null, 1),
  hasStandardCountFactor: true,
};
export const DOZEN: MeasuringUnit = {
  ...measure('doz', 'COUNT', 'pc', 12, true),
  hasStandardCountFactor: true,
};

export const UNITS: ReadonlyMap<string, MeasuringUnit> = new Map(
  [
    GRAM,
    KILOGRAM,
    OUNCE,
    POUND,
    CUP,
    TABLESPOON,
    TEASPOON,
    CAN,
    PIECE,
    DOZEN,
  ].map(unit => [unit.id, unit]),
);

/** `unit` as the reference data holds it, common and of no unit system unless said. */
export const heldUnit = (
  unit: MeasuringUnit,
  over: Partial<Unit> = {},
): Unit => ({
  symbol: unit.id,
  name: unit.id,
  isCommon: true,
  isMetric: false,
  sortOrder: 0,
  commonFractions: null,
  isContainer: false,
  step: 1,
  ...unit,
  ...over,
});

/** Units by their ids, as the device looks one up. */
export const byId = (units: readonly Unit[]): ReadonlyMap<string, Unit> =>
  new Map(units.map(unit => [unit.id, unit]));
