import { isCalendarDayInstant, purchaseDay } from '#domain/dateKey';
import { formatDateTime, formatMonthDayYear } from '#utils/formatters/date';

/** When a purchase was made: a receipt records its day and no time. */
export const purchasedAtText = (purchasedAt: string): string =>
  isCalendarDayInstant(purchasedAt)
    ? formatMonthDayYear(purchaseDay(purchasedAt))
    : formatDateTime(new Date(purchasedAt));
