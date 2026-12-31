import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { useDeleteShoppingList } from '#features/shoppingList/hooks/mutations/useDeleteShoppingList';
import { useListLifecycle } from '#features/shoppingList/hooks/useListLifecycle';
import {
  isInArchive,
  type ListDetail,
} from '#entities/shoppingList/domain/shoppingList';

interface ListArchiveOptions {
  listId: string | undefined;
  shoppingList: ListDetail | null;
  isOwner: boolean;
  /** Leaves the screen, and the list, for the lists the person shops from. */
  closeSettings: () => void;
}

/** The list's lifecycle: completed, archived, kept as a template, or deleted. */
export function useListArchiveSection({
  listId,
  shoppingList,
  isOwner,
  closeSettings,
}: ListArchiveOptions) {
  const { t } = useTranslation('shoppingList');
  const { complete, archive, keepAsTemplate, restore, busy } =
    useListLifecycle();
  const { deleteShoppingList } = useDeleteShoppingList();

  // Lifecycle status is read straight off the list (server-truth), not derived
  // from item counts.
  const status = shoppingList?.status ?? 'ACTIVE';
  const statusDisplay =
    status === 'COMPLETED'
      ? t('shoppingListScreens.listStatusCompleted')
      : status === 'ARCHIVED'
      ? t('shoppingListScreens.listStatusArchived')
      : status === 'PAUSED'
      ? t('shoppingListScreens.listStatusPaused')
      : status === 'CANCELLED'
      ? t('shoppingListScreens.listStatusCancelled')
      : status === 'TEMPLATE'
      ? t('shoppingListScreens.listStatusTemplate')
      : t('shoppingListScreens.listStatusActive');

  const beforeChange = (list: ListDetail) => ({
    ...list,
    isMyDefault: isOwner && list.isDefault,
  });

  const finishShop = async (list: ListDetail) => {
    if (!(await complete(beforeChange(list)))) return;
    Telemetry.trackEvent('shop_finished', {
      from: 'list',
      bought: list.completedItems,
      left: Math.max(0, list.totalItems - list.completedItems),
    });
  };

  const deleteList = async (id: string) => {
    // The hook reports a refusal by returning false and has already said so;
    // leaving the screen anyway strands the person on a list that still exists.
    const deleted = await deleteShoppingList(id);
    if (!deleted) return;
    // useShoppingListSelection then auto-selects the next list; leaving
    // unmounts this screen's query watcher, so a late subscription update
    // cannot trigger a refetch of the deleted list.
    closeSettings();
    toastService.success(t('shoppingListSelector.deletedToast', { count: 1 }));
  };

  return {
    statusDisplay,
    inArchive: isInArchive({ status }),
    completedAt:
      status === 'COMPLETED' ? shoppingList?.completedAt ?? null : null,
    busy,
    handleComplete: () => {
      if (!shoppingList) return;
      void finishShop(shoppingList);
      closeSettings();
    },
    handleArchive: () => {
      if (!shoppingList) return;
      void archive(beforeChange(shoppingList));
      closeSettings();
    },
    handleRestore: () => {
      if (shoppingList) void restore(shoppingList);
    },
    /** Under the name as typed, saved or not. */
    handleSaveAsTemplate: (name: string) => {
      if (!shoppingList) return;
      void keepAsTemplate(
        beforeChange(shoppingList),
        name.trim() || t('shoppingListScreens.thisList'),
      );
      closeSettings();
    },
    handleDelete: () => {
      if (!listId) return; // The delete button is hidden without a list.
      alertService.alert(
        t('labels.deleteList'),
        t('shoppingListSelector.deleteAlertMessage', { count: 1 }),
        destructiveConfirm(t('labels.delete'), () => {
          void deleteList(listId);
        }),
      );
    },
  };
}
