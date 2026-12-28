import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { useCompleteShoppingList } from '#features/shoppingList/hooks/mutations/useCompleteShoppingList';
import { useDeleteShoppingList } from '#features/shoppingList/hooks/mutations/useDeleteShoppingList';
import { useEditList } from '#features/shoppingList/offline/listWrites';
import type { ListDetail } from '#entities/shoppingList/domain/shoppingList';

interface ListArchiveOptions {
  listId: string | undefined;
  shoppingList: ListDetail | null;
  /** Leaves the screen once the list is gone for this person. */
  leaveGoneList: () => void;
}

/** The list's lifecycle: completed, archived, or deleted. */
export function useListArchiveSection({
  listId,
  shoppingList,
  leaveGoneList,
}: ListArchiveOptions) {
  const { t } = useTranslation('shoppingList');
  const { setArchived } = useEditList();
  const { completeList, reactivateList, completing, reactivating } =
    useCompleteShoppingList();
  const { deleteShoppingList } = useDeleteShoppingList();

  // Lifecycle status is read straight off the list (server-truth), not derived
  // from item counts.
  const status = shoppingList?.status ?? 'ACTIVE';
  const isCompleted = status === 'COMPLETED';
  const isArchived = status === 'ARCHIVED';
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

  const complete = async (id: string) => {
    const { completedItems: bought, totalItems } = shoppingList ?? {
      completedItems: 0,
      totalItems: 0,
    };
    if (!(await completeList(id))) return;
    Telemetry.trackEvent('shop_finished', {
      from: 'list',
      bought,
      left: Math.max(0, totalItems - bought),
    });
  };

  const archive = async (archived: boolean) => {
    if (!listId) return;
    if (!(await setArchived(listId, archived))) {
      toastService.error(t('shoppingListScreens.failedToArchive'));
    }
  };

  const deleteList = async (id: string) => {
    // The hook reports a refusal by returning false and has already said so;
    // leaving the screen anyway strands the person on a list that still exists.
    const deleted = await deleteShoppingList(id);
    if (!deleted) return;
    // useShoppingListSelection then auto-selects the next list; leaving
    // unmounts this screen's query watcher, so a late subscription update
    // cannot trigger a refetch of the deleted list.
    leaveGoneList();
  };

  return {
    statusDisplay,
    isCompleted,
    isArchived,
    completedAt: shoppingList?.completedAt ?? null,
    completing,
    reactivating,
    // Complete / reactivate — the hook owns its own failure alert and
    // optimistic revert, so this only fires the right direction.
    handleToggleComplete: () => {
      if (!listId) return;
      if (isCompleted) void reactivateList(listId);
      else void complete(listId);
    },
    handleArchiveToggle: async () => {
      if (!listId) return;
      // Restoring is non-destructive — flip straight back to active.
      if (isArchived) {
        await archive(false);
        return;
      }
      // Archiving hides the list from the active view — confirm first.
      alertService.alert(
        t('labels.archiveList'),
        t('shoppingListScreens.archiveListConfirmMessage'),
        [
          { text: t('labels.cancel'), style: 'cancel' },
          {
            text: t('labels.archiveList'),
            onPress: () => {
              void archive(true);
            },
          },
        ],
      );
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
