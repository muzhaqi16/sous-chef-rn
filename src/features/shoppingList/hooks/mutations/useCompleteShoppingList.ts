/**
 * Local-first: the new status is written to the cache PERMANENTLY before firing —
 * an absolute set keyed by the list id, so a queued replay re-applies it
 * idempotently. A failure reverts the write; a queued one keeps it.
 */

import { useTranslation } from '#i18n';
import {
  useCompleteList,
  useReactivateList,
} from '#features/shoppingList/offline/listStateWrites';

export function useCompleteShoppingList() {
  const { t } = useTranslation('shoppingList');
  // Toasted rather than alerted: the list goes back to how it was.
  const complete = useCompleteList({
    fallback: t('shoppingListScreens.failedToComplete'),
    present: 'toast',
  });
  const reactivate = useReactivateList({
    fallback: t('shoppingListScreens.failedToRestore'),
    present: 'toast',
  });

  return {
    completeList: complete.complete,
    completeListInto: complete.completeInto,
    reactivateList: reactivate.reactivate,
    completing: complete.sending,
    reactivating: reactivate.sending,
  };
}
