import { leftAsRead } from './stockDisplay';

/** An estimate in the two figures it is good for: about 15 g, not 14.787. */
export const inTwoFigures = (quantity: number): number =>
  Number(quantity.toPrecision(2));

/**
 * What an estimate takes of the `left` a stack holds, as it is shown and as it
 * is sent: all that is left, never a sliver short of it.
 */
export const estimatedDraw = (quantity: number, left: number): number =>
  quantity >= left ? left : Math.min(inTwoFigures(quantity), left);

/** The smallest part of a package an estimate names; half of it is hardly any. */
export const SMALLEST_PART = 1 / 16;

/**
 * An estimated part of a package as a person reads it: a common fraction, down
 * to a spoonful's sixteenth. Null where it is hardly any.
 */
export function estimateAsRead(quantity: number): number | null {
  if (quantity < SMALLEST_PART / 2) return null;
  return quantity < SMALLEST_PART * 1.5
    ? SMALLEST_PART
    : leftAsRead(quantity, 'COUNT');
}
