/**
 * Local-first: the reminder fields are absolute sets keyed by the list id, written
 * to the cache before firing and idempotent on a queued replay. A failure restores
 * the pre-change snapshot and alerts.
 */

import { useTranslation } from '#i18n';
import {
  useClearListReminder,
  useSetListReminder,
} from '#features/shoppingList/offline/listStateWrites';

export function useShoppingListReminder() {
  const { t } = useTranslation('shoppingList');
  const set = useSetListReminder({
    fallback: t('shoppingListScreens.failedToSetReminder'),
  });
  const clearReminder = useClearListReminder({
    fallback: t('shoppingListScreens.failedToClearReminder'),
  });

  /** On `reminderOn`, a day as `YYYY-MM-DD`. */
  const setReminder = (
    id: string,
    reminderOn: string,
    isReminderEnabled = true,
  ): Promise<boolean> => set(id, reminderOn, isReminderEnabled);

  return { setReminder, clearReminder };
}
