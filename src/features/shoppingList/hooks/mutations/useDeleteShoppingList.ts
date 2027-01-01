/**
 * Local-first: a list is hidden until the server answers, so the delete
 * survives an offline queue — a list already gone counts as deleted.
 */

import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { heldListName } from '#entities/shoppingList/shoppingListData';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { selectedShoppingListId } from '#store/accessors';
import {
  bulkDeleteShoppingListsWrite,
  deleteShoppingListWrite,
} from '#features/shoppingList/offline/localWrites';
import { showListAgain } from '#features/shoppingList/offline/shownList';
import { chunked } from '#utils/chunked';
import { refusedNames } from '#utils/errors/refusedNames';

/** The API's cap on one bulk delete. */
const LISTS_PER_DELETE = 100;

export function useDeleteShoppingList() {
  const { t } = useTranslation('shoppingList');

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
    if (wasShown) showListAgain(id);
    return false;
  };

  /** Whether it went or its delete is queued: one with a line on it stays, unsaid. */
  const deleteIfEmpty = async (id: string): Promise<boolean> => {
    const { status } = await remove.send(
      { input: { id, onlyIfEmpty: true } },
      {},
      { settle: { present: 'none' } },
    );
    return status !== 'failed';
  };

  /** Deletes the lists in one request and returns those that went. */
  const deletePage = async (ids: readonly string[]): Promise<string[]> => {
    const shown = selectedShoppingListId();
    const { status, refusedElements } = await removeMany.send({
      input: { ids: [...ids] },
    });
    if (refusedElements) {
      toastService.error(
        refusedNames(refusedElements, at => heldListName(ids[at] ?? '')),
      );
    }
    const kept =
      status === 'failed'
        ? ids
        : ids.filter((_, at) => refusedElements?.has(at));
    if (shown && kept.includes(shown)) showListAgain(shown);
    return ids.filter(id => !kept.includes(id));
  };

  /** Adds each list to `gone` as it goes. */
  const deleteInto = async (gone: Set<string>, ids: readonly string[]) => {
    const [first] = ids;
    if (first !== undefined && ids.length === 1) {
      if (await deleteShoppingList(first)) gone.add(first);
      return;
    }
    for (const page of chunked(ids, LISTS_PER_DELETE)) {
      for (const id of await deletePage(page)) gone.add(id);
    }
  };

  /**
   * Deletes the lists, says how many went and returns those; a refusal is said
   * as it comes.
   */
  const deleteShoppingLists = async (
    ids: readonly string[],
  ): Promise<ReadonlySet<string>> => {
    const gone = new Set<string>();
    try {
      await deleteInto(gone, ids);
    } catch {
      toastService.error(t('shoppingListSelector.deleteFailed'));
    }
    if (gone.size > 0) {
      toastService.success(
        t('shoppingListSelector.deletedToast', { count: gone.size }),
      );
    }
    return gone;
  };

  return { deleteShoppingList, deleteShoppingLists, deleteIfEmpty };
}
