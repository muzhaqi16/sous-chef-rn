import type { ReadingSystem, UnitType } from '#domain/measure';
import type { Unit } from '#domain/reference';
import { quantityIn } from './conversion';

/** The kinds of unit a unit system has its own of; a count has none. */
const MEASURED: ReadonlySet<UnitType> = new Set<UnitType>([
  'WEIGHT',
  'VOLUME',
  'LENGTH',
]);

/** The kitchen measures both systems use. */
const IN_BOTH_SYSTEMS: ReadonlySet<string> = new Set(['tsp', 'pinch']);

/**
 * Whether a picker offers `unit` for an amount kept in `own` to someone reading
 * `system`: a common one of that system, or of the one the amount is kept in.
 */
const isOfferedBeside = (
  own: Unit,
  unit: Unit,
  system: ReadingSystem,
): boolean =>
  !MEASURED.has(unit.type) ||
  IN_BOTH_SYSTEMS.has(unit.symbol) ||
  (unit.isCommon &&
    (unit.isMetric === own.isMetric ||
      unit.isMetric === (system === 'METRIC')));

/**
 * The units an amount kept in `own` can be stated in: `own` first, in the order
 * given, then the units each converts to by a fixed factor: those of its own
 * system before the reader's, nearest in size first. One unit stands for each
 * size of a count, since "item" is "piece" by another name.
 */
export function unitChoices(
  own: readonly Unit[],
  units: ReadonlyMap<string, Unit>,
  system: ReadingSystem,
): readonly Unit[] {
  const choices = new Map(own.map(unit => [unit.id, unit]));
  for (const unit of own) {
    const sizes = new Set([1]);
    const elsewhere = (other: Unit) =>
      other.isMetric === unit.isMetric ? 0 : 1;
    const alike = [...units.values()]
      .flatMap(other => {
        const size = quantityIn(
          { quantity: 1, unitId: other.id },
          unit.id,
          units,
        );
        return size !== null && isOfferedBeside(unit, other, system)
          ? [{ other, size }]
          : [];
      })
      .sort(
        (a, b) =>
          elsewhere(a.other) - elsewhere(b.other) ||
          Math.abs(Math.log(a.size)) - Math.abs(Math.log(b.size)),
      );
    for (const { other, size } of alike) {
      if (other.type === 'COUNT') {
        if (sizes.has(size)) continue;
        sizes.add(size);
      }
      if (!choices.has(other.id)) choices.set(other.id, other);
    }
  }
  return [...choices.values()];
}
