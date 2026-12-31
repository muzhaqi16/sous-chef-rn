import { useTranslation } from '#i18n';
import {
  isInArchive,
  type ListDetail,
  type ListStatus,
} from '#entities/shoppingList/domain/shoppingList';
import { useCompleteShoppingList } from '#features/shoppingList/hooks/mutations/useCompleteShoppingList';
import { useSetDefaultShoppingList } from '#features/shoppingList/hooks/mutations/useSetDefaultShoppingList';
import { useMarkListTemplate } from '#features/shoppingList/offline/listStateWrites';
import { useEditList } from '#features/shoppingList/offline/listWrites';
import { showListAgain } from '#features/shoppingList/offline/shownList';
import { toastService } from '#services/toastService';
import { useSetSelectedShoppingListId } from '#store/useAppStore';

type KeptList = Pick<ListDetail, 'id' | 'name' | 'status'>;

/** A list as it stands before a change of its status, which Undo puts back. */
type ListBefore = KeptList &
  Pick<ListDetail, 'completedAt' | 'totalCost' | 'templateName'> & {
    /** The default the viewer marked, which only an owner may. */
    isMyDefault: boolean;
  };

/**
 * Takes a list out of the lists to shop from, and brings it back. Each says
 * what became of the list, and a list taken out can be undone from there.
 */
export function useListLifecycle() {
  const { t } = useTranslation('shoppingList');
  const { setStatus } = useEditList();
  const { completeList, reactivateList, completing, reactivating } =
    useCompleteShoppingList();
  const { setAsDefault } = useSetDefaultShoppingList();
  const { markTemplate, sending: marking } = useMarkListTemplate({
    fallback: t('shoppingListScreens.failedToSaveTemplate'),
    present: 'toast',
  });
  const setSelectedShoppingListId = useSetSelectedShoppingListId();

  /** An update of the status, which says nothing of a refusal itself. */
  const updateStatus = async (
    id: string,
    status: Parameters<typeof setStatus>[1],
    failed: string,
  ): Promise<boolean> => {
    const stands = await setStatus(id, status);
    if (!stands) toastService.error(failed);
    return stands;
  };

  /** Puts `list` in the status it states, from `now`; whether it stands. */
  const putIn = (list: ListBefore, now: ListStatus): Promise<boolean> => {
    const { id, name, status, completedAt, totalCost, templateName } = list;
    if (status === 'COMPLETED') {
      return completeList(id, { completedAt, totalCost });
    }
    if (status === 'TEMPLATE') return markTemplate(id, templateName ?? name);
    return status === 'ACTIVE' && now === 'COMPLETED'
      ? reactivateList(id)
      : updateStatus(id, status, t('shoppingListScreens.failedToRestore'));
  };

  /** What says where a list is that was put back. */
  const putBackToast = ({ name, status, templateName }: ListBefore) => {
    if (status === 'TEMPLATE') {
      return t('shoppingListScreens.templateToast', {
        name: templateName ?? name,
      });
    }
    return isInArchive({ status })
      ? t('shoppingListScreens.backInArchiveToast', { name })
      : t('shoppingListScreens.restoredToast', { name });
  };

  const putBack = async (list: ListBefore, now: ListStatus): Promise<void> => {
    if (!(await putIn(list, now))) return;
    // A template is no list to show.
    if (list.status !== 'TEMPLATE') setSelectedShoppingListId(list.id);
    toastService.success(putBackToast(list));
    // The server passes the mark on as a list leaves ACTIVE and never gives it
    // back. Offline the row still holds it, so only `list` says it was there.
    const isToShopFrom = list.status !== 'TEMPLATE' && !isInArchive(list);
    if (list.isMyDefault && isToShopFrom) await setAsDefault(list.id);
  };

  /** `write` shows at once, so the List moves off it; a refusal goes back to it. */
  const takeOut = async (
    list: ListBefore,
    now: ListStatus,
    write: Promise<boolean>,
    done: string,
  ): Promise<boolean> => {
    setSelectedShoppingListId(null);
    if (!(await write)) {
      showListAgain(list.id);
      return false;
    }
    toastService.success(done, {
      action: {
        label: t('labels.undo'),
        onPress: () => {
          void putBack(list, now);
        },
      },
    });
    return true;
  };

  return {
    busy: completing || reactivating || marking,
    /** To shop from again, whatever it was before it was put away. */
    restore: ({ id, name, status }: KeptList) =>
      putBack(
        {
          id,
          name,
          status: 'ACTIVE',
          completedAt: null,
          totalCost: null,
          templateName: null,
          isMyDefault: false,
        },
        status,
      ),
    /** Each resolves whether the list was taken out. */
    complete: (list: ListBefore) =>
      takeOut(
        list,
        'COMPLETED',
        completeList(list.id),
        t('shoppingListScreens.completedToast', { name: list.name }),
      ),
    archive: (list: ListBefore) =>
      takeOut(
        list,
        'ARCHIVED',
        updateStatus(
          list.id,
          'ARCHIVED',
          t('shoppingListScreens.failedToArchive'),
        ),
        t('shoppingListScreens.archivedToast', { name: list.name }),
      ),
    keepAsTemplate: (list: ListBefore, templateName: string) =>
      takeOut(
        list,
        'TEMPLATE',
        markTemplate(list.id, templateName),
        t('shoppingListScreens.templateToast', { name: templateName }),
      ),
  };
}
