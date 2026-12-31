/**
 * Local-first: a list is hidden until the server answers, so the delete
 * survives an offline queue — a list already gone counts as deleted.
 */

import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { selectedShoppingListId } from '#store/accessors';
import { useSetSelectedShoppingListId } from '#store/useAppStore';
import {
  bulkDeleteShoppingListsWrite,
  deleteShoppingListWrite,
} from '#features/shoppingList/offline/localWrites';
import { chunked } from '#utils/chunked';

/** The API's cap on one bulk delete. */
const LISTS_PER_DELETE = 100;

export function useDeleteShoppingList() {
  const { t } = useTranslation('shoppingList');
  const setSelectedShoppingListId = useSetSelectedShoppingListId();

  // Toasted rather than alerted: the list simply reappears where it was.
  const settle: WriteSettle = {
    fallback: t('errors.deleteShoppingListFailed'),
    removal: true,
    present: 'toast',
  };
  const remove = useLocalWrite(deleteShoppingListWrite, settle);
  const removeMany = useLocalWrite(bulkDeleteShoppingListsWrite, settle);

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

  /** Deletes the lists in one request and returns how many went. */
  const deletePage = async (ids: readonly string[]): Promise<number> => {
    const shown = selectedShoppingListId();
    const { status, refusedElement, refusedElements } = await removeMany.send({
      input: { ids: [...ids] },
    });
    if (refusedElement) toastService.error(refusedElement.body);
    const kept =
      status === 'failed'
        ? ids
        : ids.filter((_, at) => refusedElements?.has(at));
    if (shown && kept.includes(shown)) setSelectedShoppingListId(shown);
    return ids.length - kept.length;
  };

  const countDeleted = async (ids: readonly string[]): Promise<number> => {
    const [first] = ids;
    if (first !== undefined && ids.length === 1) {
      return (await deleteShoppingList(first)) ? 1 : 0;
    }
    let count = 0;
    for (const page of chunked(ids, LISTS_PER_DELETE)) {
      count += await deletePage(page);
    }
    return count;
  };

  /**
   * Deletes the lists and says how many went; a refusal is said as it comes.
   * False when the delete itself failed, with the pick left to try again.
   */
  const deleteShoppingLists = async (ids: readonly string[]) => {
    let count = 0;
    try {
      count = await countDeleted(ids);
    } catch {
      toastService.error(t('shoppingListSelector.deleteFailed'));
      return false;
    }
    if (count > 0) {
      toastService.success(t('shoppingListSelector.deletedToast', { count }));
    }
    return true;
  };

  return { deleteShoppingList, deleteShoppingLists };
}
