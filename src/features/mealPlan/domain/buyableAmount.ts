import type { MeasuringUnit } from '#entities/unit/domain/conversion';

// In a dimension's base unit, which the API states as the gram and the
// millilitre. Less than this is spooned from a jar, never bought by measure.
const SPOONED_GRAMS = 15;
const SPOONED_MILLILITRES = 4 * 14.78676478125;

/** How far an amount may sit past a step and still be it: float noise. */
const STEP_NOISE = 1e-6;

const isSpooned = (amount: number, unit: MeasuringUnit): boolean => {
  const inBase = amount * unit.conversionFactor - STEP_NOISE;
  if (unit.type === 'WEIGHT') return inBase <= SPOONED_GRAMS;
  return unit.type === 'VOLUME' && inBase <= SPOONED_MILLILITRES;
};

/** The step a person reads an amount of `unit` in: 5 g, 1 oz, a quarter pound. */
const stepOf = (amount: number, unit: MeasuringUnit): number => {
  if (unit.type !== 'WEIGHT' && unit.type !== 'VOLUME') return 1;
  if (unit.isDisplayedAsFraction || unit.conversionFactor >= 100) return 0.25;
  if (unit.conversionFactor >= 10) return 1;
  if (amount < 100) return 5;
  return amount < 1000 ? 50 : 100;
};

/**
 * What a shop sells of an amount a plan needs, never less than it: a count or
 * a package whole, a measure up to a readable step, and null for a few spoons,
 * which are listed with no amount. A unit the device does not hold reads as a
 * count.
 */
export function buyableAmount(
  amount: number,
  unit: MeasuringUnit | null,
): number | null {
  if (unit && isSpooned(amount, unit)) return null;
  const step = unit ? stepOf(amount, unit) : 1;
  return Math.ceil(amount / step - STEP_NOISE) * step;
}
