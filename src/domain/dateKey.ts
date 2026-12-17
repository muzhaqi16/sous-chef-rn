import { addDays, differenceInCalendarDays, formatISO, parse } from 'date-fns';

/**
 * A calendar day as the MACHINE key `2026-09-03`: compared and stored, never
 * read, so never localized. Local time, so it matches the day the user sees.
 */
export const toDateKey = (date: Date): string =>
  formatISO(date, { representation: 'date' });

/**
 * A `LocalDate` key back to that day's local midnight. `new Date('2026-09-21')`
 * reads the key as UTC midnight, which is the previous day west of UTC.
 */
export const fromDateKey = (key: string): Date =>
  parse(key, 'yyyy-MM-dd', new Date());

/**
 * A receipt's purchase carries its printed day as UTC midnight: an instant with
 * no time of day, which local time reads as the day before west of UTC.
 */
export const isCalendarDayInstant = (iso: string): boolean =>
  /T00:00:00(?:\.0+)?Z$/.test(iso);

/** The day a purchase was made: a receipt's printed day, else its local day. */
export const purchaseDay = (iso: string): Date =>
  isCalendarDayInstant(iso) ? fromDateKey(iso.slice(0, 10)) : new Date(iso);

/** A run of calendar days by its first and last `LocalDate` key, both included. */
export interface DaySpan {
  readonly startsOn: string;
  readonly endsOn: string;
}

/** Whole days from one `LocalDate` key to another; negative when `to` is earlier. */
export const daysBetweenKeys = (from: string, to: string): number =>
  differenceInCalendarDays(fromDateKey(to), fromDateKey(from));

/** The `LocalDate` key `days` after `key`. */
export const addDaysToKey = (key: string, days: number): string =>
  toDateKey(addDays(fromDateKey(key), days));
