/**
 * Local-first: the list is hidden until the server answers, so the delete
 * survives an offline queue — a list already gone counts as deleted.
 */

import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { selectedShoppingListId } from '#store/accessors';
import { useSetSelectedShoppingListId } from '#store/useAppStore';
import { deleteShoppingListWrite } from '#features/shoppingList/offline/localWrites';

export function useDeleteShoppingList() {
  const { t } = useTranslation('shoppingList');
  const setSelectedShoppingListId = useSetSelectedShoppingListId();

  // Toasted rather than alerted: the list simply reappears where it was.
  const remove = useLocalWrite(deleteShoppingListWrite, {
    fallback: t('errors.deleteShoppingListFailed'),
    removal: true,
    present: 'toast',
  });

  /** `true` once the list is gone or its delete is queued; `false` when refused. */
  const deleteShoppingList = async (id: string): Promise<boolean> => {
    // The removal shows at once and the List moves off the list with it; a
    // refusal brings the list back, so the person goes back to it too.
    const wasShown = selectedShoppingListId() === id;
    const settled = await remove.send({ input: { id } });
    if (settled.status !== 'failed') return true;
    if (wasShown) setSelectedShoppingListId(id);
    return false;
  };

  /**
   * Deletes each and says how many went; a refusal is said as it comes. False
   * when the deletes themselves failed, with the pick left to try again.
   */
  const deleteShoppingLists = async (ids: readonly string[]) => {
    let outcomes: boolean[] = [];
    try {
      outcomes = await Promise.all(ids.map(deleteShoppingList));
    } catch {
      toastService.error(t('shoppingListSelector.deleteFailed'));
      return false;
    }
    const count = outcomes.filter(Boolean).length;
    if (count > 0) {
      toastService.success(t('shoppingListSelector.deletedToast', { count }));
    }
    return true;
  };

  return { deleteShoppingList, deleteShoppingLists };
}
