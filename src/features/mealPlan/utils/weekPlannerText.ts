import { isSameMonth } from 'date-fns';
import { fromDateKey } from '#domain/dateKey';
import type { DinnerReason } from '#features/mealPlan/domain/dinnerScore';
import type { Translate } from '#i18n/types';
import {
  formatDayOfMonth,
  formatMonthDay,
  formatWeekdayShort,
} from '#utils/formatters/date';

/** "Thu 17", as short as a chip needs; "Fri Jan 1" once the month has turned. */
export const nightLabel = (day: string, firstDay = day): string => {
  const date = fromDateKey(day);
  const dayShown = isSameMonth(date, fromDateKey(firstDay))
    ? formatDayOfMonth(date)
    : formatMonthDay(date);
  return `${formatWeekdayShort(date)} ${dayShown}`;
};

/** Why the planner proposed a dinner. */
export function dinnerReasonText(
  reason: DinnerReason,
  t: Translate<'mealPlan'>,
): string {
  switch (reason.kind) {
    case 'usesExpiring':
      return t('weekPlanner.reasonUsesExpiring', {
        names: reason.itemNames.join(', '),
        count: reason.itemNames.length,
      });
    case 'ownStars':
      return t('weekPlanner.reasonOwnStars', { count: reason.stars });
    case 'cookedAgain':
      return t('weekPlanner.reasonCookedAgain', { count: reason.times });
    case 'inPantry':
      return t('weekPlanner.reasonInPantry');
    case 'saved':
      return t('weekPlanner.reasonSaved');
    case 'wellRated':
      return t('weekPlanner.reasonWellRated');
    case 'new':
      return t('weekPlanner.reasonNew');
  }
}
