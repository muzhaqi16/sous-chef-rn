import { addDaysToKey, fromDateKey, type DaySpan } from './dateKey';

/**
 * The day every week in the app starts on: Monday, as ISO 8601 and the API's
 * weekly figures count weeks. Numbered as `Date.getDay` and date-fns number
 * days, Sunday being 0.
 */
export const WEEK_STARTS_ON = 1;

/** The week holding `day`, a `LocalDate` key, from its first day to its last. */
export function weekOf(day: string): DaySpan {
  const intoWeek = (fromDateKey(day).getDay() - WEEK_STARTS_ON + 7) % 7;
  const startsOn = addDaysToKey(day, -intoWeek);
  return { startsOn, endsOn: addDaysToKey(startsOn, 6) };
}
