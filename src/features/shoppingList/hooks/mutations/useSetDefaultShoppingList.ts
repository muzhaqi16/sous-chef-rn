/**
 * Local-first, via the dedicated markShoppingListAsDefault: the server unsets the
 * other default in the same transaction, so only THIS list's flag flips locally
 * (an absolute set keyed by the list id, idempotent on a queued replay) and the
 * stale one clears when the response lands — a brief two-defaults flash.
 */

import { useTranslation } from '#i18n';
import { useMarkListDefault } from '#features/shoppingList/offline/listStateWrites';

export function useSetDefaultShoppingList() {
  const { t } = useTranslation('shoppingList');
  const setAsDefault = useMarkListDefault({
    fallback: t('shoppingListScreens.failedToSetDefault'),
  });

  return { setAsDefault };
}
