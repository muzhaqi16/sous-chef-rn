import { useTranslation } from '#i18n';
import type { ListDetail } from '#entities/shoppingList/domain/shoppingList';
import { useCompleteShoppingList } from '#features/shoppingList/hooks/mutations/useCompleteShoppingList';
import { useMarkListTemplate } from '#features/shoppingList/offline/listStateWrites';
import { useEditList } from '#features/shoppingList/offline/listWrites';
import { toastService } from '#services/toastService';
import { useSetSelectedShoppingListId } from '#store/useAppStore';

type KeptList = Pick<ListDetail, 'id' | 'name' | 'status'>;

/**
 * Takes a list out of the lists to shop from, and brings it back. Each says
 * what became of the list, and a list taken out can be undone from there.
 */
export function useListLifecycle() {
  const { t } = useTranslation('shoppingList');
  const { setArchived } = useEditList();
  const { completeList, reactivateList, completing, reactivating } =
    useCompleteShoppingList();
  const { markTemplate, sending: marking } = useMarkListTemplate({
    fallback: t('shoppingListScreens.failedToSaveTemplate'),
    present: 'toast',
  });
  const setSelectedShoppingListId = useSetSelectedShoppingListId();

  const restore = async ({ id, name, status }: KeptList): Promise<void> => {
    // Reopening a completed list is a write of its own; the update refuses it.
    const isCompleted = status === 'COMPLETED';
    const restored = isCompleted
      ? await reactivateList(id)
      : await setArchived(id, false);
    if (!restored) {
      if (!isCompleted) {
        toastService.error(t('shoppingListScreens.failedToRestore'));
      }
      return;
    }
    setSelectedShoppingListId(id);
    toastService.success(t('shoppingListScreens.restoredToast', { name }));
  };

  /** `write` shows at once, so the List moves off it; a refusal goes back to it. */
  const takeOut = async (
    list: KeptList,
    write: Promise<boolean>,
    done: string,
  ): Promise<boolean> => {
    setSelectedShoppingListId(null);
    if (!(await write)) {
      setSelectedShoppingListId(list.id);
      return false;
    }
    toastService.success(done, {
      action: {
        label: t('labels.undo'),
        onPress: () => {
          void restore(list);
        },
      },
    });
    return true;
  };

  return {
    busy: completing || reactivating || marking,
    restore,
    /** Each resolves whether the list was taken out. */
    complete: (list: KeptList) =>
      takeOut(
        { ...list, status: 'COMPLETED' },
        completeList(list.id),
        t('shoppingListScreens.completedToast', { name: list.name }),
      ),
    archive: async (list: KeptList) => {
      const archived = await takeOut(
        { ...list, status: 'ARCHIVED' },
        setArchived(list.id, true),
        t('shoppingListScreens.archivedToast', { name: list.name }),
      );
      if (!archived) {
        toastService.error(t('shoppingListScreens.failedToArchive'));
      }
      return archived;
    },
    keepAsTemplate: (list: KeptList, templateName: string) =>
      takeOut(
        { ...list, status: 'TEMPLATE' },
        markTemplate(list.id, templateName),
        t('shoppingListScreens.templateToast', { name: templateName }),
      ),
  };
}
