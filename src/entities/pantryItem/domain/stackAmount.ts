import {
  readingOf,
  type Amount,
  type Measure,
  type ReadingSystem,
} from '#domain/measure';
import { isSameQuantity } from '#domain/quantityText';
import {
  quantityIn,
  type MeasuringUnits,
} from '#entities/unit/domain/conversion';
import type { PantryItem } from './pantryItem';
import { snapStock } from './stockDisplay';

/** The unit a stack is kept in, and what one of it holds. */
export interface StackMeasure {
  readonly unitId: string;
  /** One package's content (500 g), when it is known. */
  readonly packageSize: Amount | null;
  /** What one package divides into (12 slices), when it is known. */
  readonly portions: Amount | null;
  /** About what one package holds of a measure no fact relates to it. */
  readonly estimated?: Amount;
}

/** What a row, or one of its packages, states of what one of its unit holds. */
interface StatedContents {
  readonly unitId: string;
  readonly size: { readonly value: number; readonly unitId: string } | null;
  /** How many portions one divides into; zero says as little as none. */
  readonly portions: number | null;
  readonly portionUnitId: string | null | undefined;
}

export const stackMeasure = ({
  unitId,
  size,
  portions,
  portionUnitId,
}: StatedContents): StackMeasure => ({
  unitId,
  packageSize: size && { quantity: size.value, unitId: size.unitId },
  portions:
    portions && portionUnitId
      ? { quantity: portions, unitId: portionUnitId }
      : null,
});

/** One of the stack's own unit, stated in `unitId`; null where nothing says. */
function onePackageIn(
  { unitId: ownUnitId, packageSize, portions, estimated }: StackMeasure,
  unitId: string,
  units: MeasuringUnits,
): number | null {
  for (const one of [
    { quantity: 1, unitId: ownUnitId },
    packageSize,
    portions,
    estimated,
  ]) {
    const stated = one && quantityIn(one, unitId, units);
    if (stated) return stated;
  }
  return null;
}

/**
 * `amount` of a stack in the unit `unitId`: by the units' own factors, else by
 * what one of its packages holds (250 g is half a 500 g bag). Null where only
 * the food could say how the two compare (a cup of flour in grams).
 */
export function stackAmountIn(
  amount: Amount,
  unitId: string,
  stack: StackMeasure,
  units: MeasuringUnits,
): number | null {
  const direct = quantityIn(amount, unitId, units);
  if (direct !== null) return snapStock(direct);
  const from = onePackageIn(stack, amount.unitId, units);
  const to = onePackageIn(stack, unitId, units);
  return from === null || to === null
    ? null
    : snapStock((amount.quantity * to) / from);
}

/** `stack` measured in `unitId` too, of which one takes about `takes` of it. */
export function withEstimate(
  stack: StackMeasure,
  { unitId, takes }: { readonly unitId: string; readonly takes: Amount },
  units: MeasuringUnits,
): StackMeasure {
  const held = onePackageIn(stack, takes.unitId, units);
  return held === null || takes.quantity <= 0
    ? stack
    : { ...stack, estimated: { quantity: held / takes.quantity, unitId } };
}

/** What says how much a stack holds, by its own unit and by what is inside. */
export type StackContents = Pick<
  PantryItem,
  | 'heldQuantity'
  | 'unitId'
  | 'remaining'
  | 'remainingPortions'
  | 'portionUnitId'
>;

/**
 * What a stack holds in the unit `unitId`: by its own unit, else by what its
 * packages weigh or divide into. Null where only the food could say.
 */
export function stackHeldIn(
  {
    heldQuantity,
    unitId: ownUnitId,
    remaining,
    remainingPortions,
    portionUnitId,
  }: StackContents,
  unitId: string,
  units: MeasuringUnits,
): number | null {
  const readings = [
    { quantity: heldQuantity, unitId: ownUnitId },
    remaining && { quantity: remaining.value, unitId: remaining.unitId },
    remainingPortions !== null && portionUnitId
      ? { quantity: remainingPortions, unitId: portionUnitId }
      : null,
  ];
  for (const reading of readings) {
    const held = reading && quantityIn(reading, unitId, units);
    if (held !== null) return snapStock(held);
  }
  return null;
}

/** `share` of a measure, in both its readings. */
export const shareOfMeasure = (measure: Measure, share: number): Measure => {
  const { value, metric, imperial } = measure;
  return {
    ...measure,
    value: snapStock(value * share),
    metric: { ...metric, value: snapStock(metric.value * share) },
    imperial: { ...imperial, value: snapStock(imperial.value * share) },
  };
};

/**
 * An amount in a stack's own unit, by what is inside it, where that is how the
 * stack is shown (a bag and a bit is 0.825 kg); null for one shown by its count.
 */
export function insideOf(
  amount: number,
  {
    heldQuantity,
    unitId,
    displayUnit,
    amountLeft,
  }: Pick<PantryItem, 'heldQuantity' | 'unitId' | 'displayUnit' | 'amountLeft'>,
): Measure | null {
  const byCount =
    amountLeft.unitId === unitId || amountLeft.unitId === displayUnit?.id;
  if (byCount || heldQuantity <= 0) return null;
  return shareOfMeasure(amountLeft, amount / heldQuantity);
}

type PackagedStack = Pick<
  PantryItem,
  'unitId' | 'unit' | 'portionsPerTrackingUnit' | 'portionUnitId'
>;

/**
 * An amount in a stack's own unit as a person says it: whole packages, and a
 * part of one in its pieces where it holds any (7 eggs of a carton).
 */
export function asPackagesOrPieces(
  amount: number,
  { unitId, unit, portionsPerTrackingUnit, portionUnitId }: PackagedStack,
): Amount {
  const isWhole = isSameQuantity(amount, Math.round(amount));
  const isPieces =
    unit?.type === 'COUNT' &&
    !isWhole &&
    portionsPerTrackingUnit &&
    portionUnitId;
  return isPieces
    ? {
        quantity: snapStock(amount * portionsPerTrackingUnit),
        unitId: portionUnitId,
      }
    : { quantity: amount, unitId };
}

type MovedStack = PackagedStack &
  Pick<PantryItem, 'heldQuantity' | 'amountLeft'>;

/**
 * What a stack gained or lost, as a person says it: by its packages, and what
 * is weighed in the unit they read it in. Null where it did not move.
 */
export function amountMoved(
  before: MovedStack,
  after: MovedStack,
  system: ReadingSystem,
): Amount | null {
  const held = Math.abs(after.heldQuantity - before.heldQuantity);
  const own = held > 0 ? asPackagesOrPieces(held, before) : null;
  if (before.unit?.type === 'COUNT') return own;
  const was = readingOf(before.amountLeft, system);
  const is = readingOf(after.amountLeft, system);
  if (was.unitId !== is.unitId) return own;
  const read = snapStock(Math.abs(is.value - was.value));
  return read > 0 ? { quantity: read, unitId: is.unitId } : null;
}
