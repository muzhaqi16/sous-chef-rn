import type { Amount } from '#domain/measure';
import type { CountedUnit } from './unit';

/** A unit with what says how it compares with another. */
export type MeasuringUnit = Pick<
  CountedUnit,
  | 'id'
  | 'type'
  | 'isDisplayedAsFraction'
  | 'baseUnitId'
  | 'conversionFactor'
  | 'hasStandardCountFactor'
>;

/** The units the device holds, by id. */
export type MeasuringUnits = ReadonlyMap<string, MeasuringUnit>;

const baseOf = (unit: MeasuringUnit): string => unit.baseUnitId ?? unit.id;

// A can and a bag both name the piece as their base, yet neither is a piece:
// the API's factor holds between counts only where both carry this.
const hasFactor = (unit: MeasuringUnit): boolean =>
  unit.type !== 'COUNT' || unit.hasStandardCountFactor;

/**
 * `amount` in the unit `unitId`, by the units' own factors; null where only
 * the item could say how the two compare (a cup against a gram).
 */
export function quantityIn(
  { quantity, unitId }: Amount,
  inUnitId: string,
  units: MeasuringUnits,
): number | null {
  if (unitId === inUnitId) return quantity;
  const from = units.get(unitId);
  const to = units.get(inUnitId);
  if (!from || !to || !hasFactor(from) || !hasFactor(to)) return null;
  return baseOf(from) === baseOf(to)
    ? (quantity * from.conversionFactor) / to.conversionFactor
    : null;
}

/**
 * Two amounts as one, in the larger of their units (a cup and four spoons read
 * in cups); null where they do not convert.
 */
export function sumOf(
  a: Amount,
  b: Amount,
  units: MeasuringUnits,
): Amount | null {
  const sizeOf = ({ unitId }: Amount) =>
    units.get(unitId)?.conversionFactor ?? 0;
  const [larger, smaller] = sizeOf(b) > sizeOf(a) ? [b, a] : [a, b];
  const added = quantityIn(smaller, larger.unitId, units);
  return added === null
    ? null
    : { quantity: larger.quantity + added, unitId: larger.unitId };
}

/** `amounts` added up, one for each unit that converts to none before it. */
export function addedUp(
  amounts: readonly Amount[],
  units: MeasuringUnits,
): readonly Amount[] {
  const totals: Amount[] = [];
  for (const amount of amounts) {
    const at = totals.findIndex(total => sumOf(total, amount, units) !== null);
    const total = totals[at];
    const sum = total && sumOf(total, amount, units);
    if (sum) totals[at] = sum;
    else totals.push(amount);
  }
  return totals;
}
