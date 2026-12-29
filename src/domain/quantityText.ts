import Fraction from 'fraction.js';

/**
 * Reads text the API was sent or returned (`1.250`, `1 1/4`). Its separator is
 * a period whatever the device uses, so it never goes through the device-aware
 * parser, which reads `1.250` as a thousand on a comma device. Null if unreadable.
 */
export function parseStoredQuantityText(text: string): number | null {
  const trimmed = text.trim();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (!trimmed) return null;
  try {
    return new Fraction(trimmed).valueOf();
  } catch {
    return null;
  }
}

/** Every quantity the app renders or seeds is at most this precise: 1/8 is 0.125. */
export const QUANTITY_DECIMALS = 3;

// Cooking-friendly denominators; anything else falls back to a decimal, so no
// list reads "7/10 cup".
const COOKING_DENOMINATORS = new Set([2, 3, 4, 6, 8]);

// Two quantities equal to `QUANTITY_DECIMALS` places are the same quantity, so a
// float32 round trip (the API echoes 1/3 as 0.33333334) still reads 1/3.
export const SAME_QUANTITY_TOLERANCE = 0.5 * 10 ** -QUANTITY_DECIMALS;

const FLOAT_NOISE = 1e-9;

/** Whether two figures are one quantity: 0.3125 is the 0.313 a field shows. */
export const isSameQuantity = (one: number, other: number): boolean =>
  Math.abs(one - other) < SAME_QUANTITY_TOLERANCE + FLOAT_NOISE;

// Seeds the fraction as an integer PAIR: fraction.js's float constructor
// searches for an exact rational, and that search costs 273 ms for 0.33333334
// on device. Six digits is three orders past what a quantity displays.
const SCALE = 1e6;

/** The cooking fraction equal to the value to three places, or null when none is. */
export function cookingFraction(quantity: number): Fraction | null {
  const scaled = Math.round(quantity * SCALE);
  // A quantity this large has no cooking fraction to find anyway.
  if (!Number.isSafeInteger(scaled)) return null;
  const simplified = new Fraction(scaled, SCALE).simplify(
    SAME_QUANTITY_TOLERANCE,
  );
  return COOKING_DENOMINATORS.has(Number(simplified.d)) ? simplified : null;
}
