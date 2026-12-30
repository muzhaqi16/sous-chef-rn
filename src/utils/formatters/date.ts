import { format, formatDistanceToNow, isSameDay } from 'date-fns';
import { getDateLanguage } from '#utils/dateLocale';

/**
 * Display dates in the INTERFACE language, its words and its order: a pattern
 * holding both a day and a month is the language's (`getDateLanguage`), never
 * written here. MACHINE keys (`'yyyy-MM-dd'`) belong nowhere near here.
 */
const display = (date: Date, pattern: string): string =>
  format(date, pattern, { locale: getDateLanguage().locale });

const patterns = () => getDateLanguage().patterns;

export const formatMonthDay = (date: Date): string =>
  display(date, patterns().monthDay);

export const formatMonthDayYear = (date: Date): string =>
  display(date, patterns().monthDayYear);

export const formatMonthYear = (date: Date): string =>
  display(date, 'MMM yyyy');

/** A month standing alone, as a calendar titles it: `L`, not `M`, which some languages inflect. */
export const formatCalendarMonthYear = (date: Date): string =>
  display(date, 'LLLL yyyy');

export const formatCalendarMonthShort = (date: Date): string =>
  display(date, 'LLL');

export const formatYear = (date: Date): string => display(date, 'yyyy');

export const formatWeekdayMonthDay = (date: Date): string =>
  display(date, patterns().weekdayMonthDay);

export const formatFullWeekdayMonthDay = (date: Date): string =>
  display(date, patterns().fullWeekdayMonthDay);

export const formatWeekdayShort = (date: Date): string => display(date, 'EEE');

export const formatDayOfMonth = (date: Date): string => display(date, 'd');

/** The locale's own time of day: `6:30 PM` in en, `18:30` in es. */
export const formatTimeOfDay = (date: Date): string => display(date, 'p');

/** `Nov 4, 2026, 3:07 PM` in en, `4 nov 2026, 15:07` in es. */
export const formatDateTime = (date: Date): string =>
  `${formatMonthDayYear(date)}, ${formatTimeOfDay(date)}`;

/** The date in figures: `11/04/2026` in en, `04/11/2026` in es. */
export const formatShortDate = (date: Date): string =>
  display(date, patterns().shortDate);

/** `Nov 4 – Nov 10`; one day alone is that day. */
export const formatDateRange = (start: Date, end: Date): string =>
  isSameDay(start, end)
    ? formatMonthDay(start)
    : `${formatMonthDay(start)} – ${formatMonthDay(end)}`;

/** A range whose end carries the year, for a span that can cross one. */
export const formatDateRangeWithYear = (start: Date, end: Date): string =>
  `${formatMonthDay(start)} - ${formatMonthDayYear(end)}`;

/**
 * `2 days ago`, in the interface language. Without the locale date-fns writes
 * English regardless — the same trap as {@link display}, and easier to miss
 * because the output still reads like a sentence.
 */
export const formatRelativeToNow = (date: Date): string =>
  formatDistanceToNow(date, {
    addSuffix: true,
    locale: getDateLanguage().locale,
  });
