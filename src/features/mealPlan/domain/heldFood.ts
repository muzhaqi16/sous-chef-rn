import { cookingFraction } from '#domain/quantityText';
import type { Amount } from '#domain/measure';
import {
  addedUp,
  quantityIn,
  type MeasuringUnit,
  type MeasuringUnits,
} from '#entities/unit/domain/conversion';
import type { ServingStack } from './pantryCover';

/** What the pantry holds of a food, as a person compares it with a need. */
export interface HeldFood {
  /** What compares with the need, added up. */
  readonly counted: readonly Amount[];
  /** What `counted` comes to in the unit needed, where that explains it. */
  readonly about: Amount | null;
  /** What nothing compares with the need. */
  readonly uncounted: readonly Amount[];
}

/** A stack set against a need, whose unit is null when it states no amount. */
export interface StackForNeed {
  readonly stack: ServingStack;
  readonly neededUnitId: string | null;
}

/**
 * Three figures: enough to compare by. A count, and a unit shown in fractions,
 * keeps what it can write exactly: 1250 pc, 1 1/3 cups.
 */
export const roughly = (
  { quantity, unitId }: Amount,
  units: ReadonlyMap<
    string,
    Pick<MeasuringUnit, 'isDisplayedAsFraction' | 'type'>
  >,
): Amount => {
  const unit = units.get(unitId);
  const isShownWhole = !!unit?.isDisplayedAsFraction || unit?.type === 'COUNT';
  const isWrittenExactly =
    Number.isInteger(quantity) || cookingFraction(quantity) !== null;
  return {
    quantity:
      isShownWhole && isWrittenExactly
        ? quantity
        : Number(quantity.toPrecision(3)),
    unitId,
  };
};

/** How one unit's amount is found in another: 1 kg is 1000 g to anyone. */
const conversionBetween = (
  fromUnitId: string,
  toUnitId: string,
  units: MeasuringUnits,
): 'plain' | 'units' | 'food' => {
  const factor = quantityIn(
    { quantity: 1, unitId: fromUnitId },
    toUnitId,
    units,
  );
  // Only the food says it: a loaf in grams.
  if (factor === null) return 'food';
  const power = Math.log10(factor);
  return Math.abs(power - Math.round(power)) < 1e-9 ? 'plain' : 'units';
};

/** What `stacks` hold in the unit `unitId`; null where one does not say. */
const heldIn = (
  stacks: readonly StackForNeed[],
  unitId: string,
  units: MeasuringUnits,
): number | null =>
  stacks.reduce<number | null>((sum, { stack, neededUnitId }) => {
    if (sum === null || stack.available === null || !neededUnitId) return null;
    const held = { quantity: stack.available, unitId: neededUnitId };
    const added = quantityIn(held, unitId, units);
    return added === null ? null : sum + added;
  }, 0);

/**
 * The whole of `stacks` beside a need of `needed`. `about` says what a unit of
 * the food's own comes to; with `statesNeed`, so does one of another system,
 * as the two amounts are read together.
 */
export function heldOf(
  stacks: readonly StackForNeed[],
  needed: readonly Amount[],
  units: MeasuringUnits,
  { statesNeed }: { statesNeed: boolean },
): HeldFood {
  const shownBy = (from: readonly StackForNeed[]) =>
    addedUp(
      from.map(({ stack }) => stack.shown),
      units,
    );
  const compared = stacks.filter(({ stack }) => stack.available !== null);
  const counted = shownBy(compared);
  const uncounted = shownBy(
    stacks.filter(({ stack }) => stack.available === null),
  );

  // Against two amounts that do not convert, one figure explains nothing.
  const [need, another] = needed;
  if (!need || another) return { counted, about: null, uncounted };
  const conversions = counted.map(({ unitId }) =>
    conversionBetween(unitId, need.unitId, units),
  );
  const isExplained =
    conversions.includes('food') ||
    (statesNeed && conversions.includes('units'));
  const quantity = isExplained ? heldIn(compared, need.unitId, units) : null;
  return {
    counted,
    about:
      quantity === null
        ? null
        : roughly({ quantity, unitId: need.unitId }, units),
    uncounted,
  };
}
