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
  const complete = useCompleteList({
    fallback: t('shoppingListScreens.failedToComplete'),
  });
  const reactivate = useReactivateList({
    fallback: t('shoppingListScreens.failedToReactivate'),
  });

  return {
    completeList: complete.complete,
    reactivateList: reactivate.reactivate,
    completing: complete.sending,
    reactivating: reactivate.sending,
  };
}
