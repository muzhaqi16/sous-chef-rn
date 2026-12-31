import type { Translate } from '#i18n/types';
import {
  isInArchive,
  type ListSummary,
} from '#entities/shoppingList/domain/shoppingList';
import { formatMonthDayYear } from '#utils/formatters/date';
import { personName } from '#utils/formatters/memberFormatters';

/** What a list says under its name: how it ended, else who shared it. */
export function listCaption(
  list: Pick<ListSummary, 'status' | 'completedAt' | 'ownerships'>,
  isOwner: boolean,
  t: Translate<'shoppingList'>,
): string | null {
  if (isInArchive(list)) {
    if (list.status !== 'COMPLETED') {
      return t('shoppingListScreens.listStatusArchived');
    }
    return list.completedAt
      ? t('shoppingListSelector.completedOn', {
          date: formatMonthDayYear(new Date(list.completedAt)),
        })
      : t('shoppingListScreens.listStatusCompleted');
  }
  if (isOwner) return null;
  return t('shoppingListSelector.sharedBy', {
    name:
      personName(list.ownerships[0]?.user) ??
      t('shoppingListSelector.sharedBySomeone'),
  });
}
