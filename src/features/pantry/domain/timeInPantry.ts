import { daysBetweenKeys, toDateKey } from '#domain/dateKey';

/**
 * Whole calendar days a stack has been in the pantry, both days read in the
 * device's zone: one added late yesterday is a day old, whatever the hours.
 * Never below zero, for an added time a clock behind the server's puts ahead
 * of `today`. Null when no added time is known.
 */
export const daysInPantry = (
  stockedAt: string | null,
  today: string,
): number | null =>
  stockedAt
    ? Math.max(0, daysBetweenKeys(toDateKey(new Date(stockedAt)), today))
    : null;
