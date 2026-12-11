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
