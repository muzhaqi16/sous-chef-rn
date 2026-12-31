import type { Amount } from '#domain/measure';
import { cookingFraction, isSameQuantity } from '#domain/quantityText';
import type { Unit } from '#domain/reference';
import { quantityIn } from './conversion';

/** How far a figure rounded to its unit's step may sit from the amount and still be it. */
const CLOSE = 0.08;

const atStep = (quantity: number, { step }: Unit): number =>
  step > 0 ? Math.round(quantity / step) * step : quantity;

/** The figure a spoon, a cup or a scale marked in `unit` can measure; null for none. */
function measurable(quantity: number, unit: Unit): number | null {
  const whole = Math.round(quantity);
  if (whole > 0 && isSameQuantity(quantity, whole)) return whole;
  const isFraction =
    unit.isDisplayedAsFraction && cookingFraction(quantity) !== null;
  if (isFraction && quantity >= unit.step) return quantity;
  const rounded = atStep(quantity, unit);
  return Math.abs(rounded - quantity) <= CLOSE * quantity ? rounded : null;
}

/**
 * `amount` as a cook measures it, for showing only: 3/32 of a cup is 1 1/2 tbsp.
 * In its own unit where that has a mark for it, else the next smaller one of its
 * kind that has; `beside`, the unit of the food it stands in for, comes before
 * its own where smaller, so 2 tbsp of butter is 2 tbsp of oil, not 1/8 cup, but
 * only short of the next unit up: 1/2 cup is never 24 tsp.
 */
export function kitchenAmount(
  amount: Amount,
  units: ReadonlyMap<string, Unit>,
  beside?: string | null,
): Amount {
  const own = units.get(amount.unitId);
  if (!own || (own.type !== 'VOLUME' && own.type !== 'WEIGHT')) return amount;

  const inUnit = (unit: Unit) => {
    const quantity = quantityIn(amount, unit.id, units);
    return quantity === null ? [] : [{ unit, quantity }];
  };
  const isSmaller = (unit: Unit, than: Unit) =>
    unit.conversionFactor < than.conversionFactor;
  /** The common units marked as `unit` is, the largest first. */
  const markedLike = (unit: Unit) =>
    [...units.values()]
      .filter(
        other =>
          other.isCommon &&
          other.type === unit.type &&
          other.isMetric === unit.isMetric &&
          other.isDisplayedAsFraction === unit.isDisplayedAsFraction,
      )
      .sort((a, b) => b.conversionFactor - a.conversionFactor);
  const smaller = markedLike(own).filter(unit => isSmaller(unit, own));
  const steps = [own, ...smaller].flatMap(inUnit);

  const wanted = beside ? units.get(beside) : undefined;
  const nextUp =
    wanted &&
    markedLike(wanted)
      .filter(unit => isSmaller(wanted, unit))
      .at(-1);
  const fillsNextUp = nextUp
    ? inUnit(nextUp).some(({ quantity }) => quantity >= 1)
    : false;
  const preferred =
    wanted && isSmaller(wanted, own) && !fillsNextUp ? inUnit(wanted) : [];
  for (const { unit, quantity } of [...preferred, ...steps]) {
    const figure = measurable(quantity, unit);
    if (figure !== null) return { quantity: figure, unitId: unit.id };
  }
  // No unit has a mark for it: the nearest one, in the largest it fills.
  const nearest = steps.find(({ quantity }) => quantity >= 1) ?? steps.at(-1);
  if (!nearest) return amount;
  const { unit, quantity } = nearest;
  // Under the smallest spoon a fraction still reads: 1/8 tsp is never 1/4.
  const isPinch = unit.isDisplayedAsFraction && cookingFraction(quantity);
  const figure = isPinch ? quantity : atStep(quantity, unit) || quantity;
  return { quantity: figure, unitId: unit.id };
}
