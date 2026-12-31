import { fromDateKey } from '#domain/dateKey';
import {
  expiryAlert,
  expiryWhen,
  isDueCheck,
  readExpiry,
  type ExpiryReading,
} from '#domain/expiry';
import {
  isKeptFrozen,
  type PantryItem,
} from '#entities/pantryItem/domain/pantryItem';
import { formatCondition } from '#features/pantry/hooks/usePantryItemTransformation';
import type { Translate } from '#i18n/types';
import { formatMonthDayYear } from '#utils/formatters/date';

/**
 * The summary's expiry, on one line like its neighbours: the header names the
 * state, so the value is only when.
 */
export function expirySummary(
  expiry: ExpiryReading | null,
  t: Translate<'pantry'>,
): { header: string; value: string } {
  if (!expiry) {
    return {
      header: t('pantryItemDetail.expiring'),
      value: t('pantryItemDetail.noExpiry'),
    };
  }
  const header = expiry.frozen
    ? t(expiry.days < 0 ? 'labels.pastBest' : 'labels.bestQuality')
    : isDueCheck(expiry)
    ? t('labels.expiryDueCheck')
    : expiry.state === 'passed'
    ? t('labels.expired')
    : t('pantryItemDetail.expiring');
  return { header, value: expiryWhen(expiry, t) };
}

/**
 * A stack's condition, where it is a concern. The server marks a stack by its
 * date alone, and frozen food past it is only past its best; a mark its date
 * does not explain is a person's, and shows.
 */
export function conditionText(
  item: Parameters<typeof isKeptFrozen>[0] &
    Pick<PantryItem, 'condition' | 'expiresOn' | 'expiryKind'>,
  today: string,
  t: Translate<'pantry'>,
): string | null {
  const alert = expiryAlert(readExpiry(item.expiresOn, item.expiryKind, today));
  const isOnlyPastBest =
    item.condition === 'EXPIRED' && isKeptFrozen(item) && alert === 'danger';
  return isOnlyPastBest ? null : formatCondition(item.condition, t);
}

/** How long a food keeps, sealed and opened; null where neither is known. */
export function shelfLifeText(
  days: number | null | undefined,
  openedDays: number | null | undefined,
  t: Translate<'pantry'>,
): string | null {
  if (days != null) {
    return openedDays != null
      ? t('pantryItemDetail.shelfLifeBoth', { days, openedDays })
      : t('labels.durationDays', { count: days });
  }
  return openedDays != null
    ? t('pantryItemDetail.shelfLifeOpened', { days: openedDays })
    : null;
}

/**
 * What stands for a date nobody gave: the server's estimate, shown where its
 * item says how long it keeps. A phone with no account has no one to make one.
 */
export function unstatedDateText(
  estimate: string | null,
  withoutAccount: boolean,
  t: Translate<'pantry'>,
): string {
  if (withoutAccount) return t('stockCount.noDate');
  return estimate
    ? t('restockItem.estimatedDate', {
        date: formatMonthDayYear(fromDateKey(estimate)),
      })
    : t('restockItem.willEstimate');
}
