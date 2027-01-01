import { useState } from 'react';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { useDeleteShoppingList } from '#features/shoppingList/hooks/mutations/useDeleteShoppingList';
import { useListLifecycle } from '#features/shoppingList/hooks/useListLifecycle';
import { useListsToMoveTo } from '#features/shoppingList/hooks/useListsToMoveTo';
import type { MoveTarget } from '#features/shoppingList/hooks/useUnboughtMove';
import { useShowListUnasked } from '#store/useAppStore';
import { generateEntityId } from '#utils/generateEntityId';
import {
  isInArchive,
  type ListDetail,
} from '#entities/shoppingList/domain/shoppingList';

interface ListArchiveOptions {
  listId: string | undefined;
  shoppingList: ListDetail | null;
  isOwner: boolean;
  /** The viewer may take its items off it, as moving them does. */
  canMoveItems: boolean;
  /** Leaves the screen, and the list, for the lists the person shops from. */
  closeSettings: () => void;
}

/** The list's lifecycle: completed, archived, kept as a template, or deleted. */
export function useListArchiveSection({
  listId,
  shoppingList,
  isOwner,
  canMoveItems,
  closeSettings,
}: ListArchiveOptions) {
  const { t } = useTranslation('shoppingList');
  const { complete, completeAndMove, archive, keepAsTemplate, restore, busy } =
    useListLifecycle();
  const { deleteShoppingList } = useDeleteShoppingList();
  const listsToMoveTo = useListsToMoveTo(listId);
  const showListUnasked = useShowListUnasked();
  const [asksWhereTo, setAsksWhereTo] = useState(false);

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

  const leftToBuy = (list: ListDetail) =>
    Math.max(0, list.totalItems - list.completedItems);

  const finishShop = async (list: ListDetail, completed: Promise<boolean>) => {
    if (!(await completed)) return;
    Telemetry.trackEvent('shop_finished', {
      from: 'list',
      bought: list.completedItems,
      left: leftToBuy(list),
    });
  };

  /** Completes the list with what is left to buy still on it. */
  const completeAsIs = (list: ListDetail) => {
    void finishShop(list, complete(beforeChange(list)));
    closeSettings();
  };

  const completeInto = (list: ListDetail, target: MoveTarget) => {
    void finishShop(list, completeAndMove(beforeChange(list), target));
    closeSettings();
    // The app's pick, not the person's: a refusal goes back to this list.
    showListUnasked(target.id);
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
    /** Asks first where what is left to buy goes, where the viewer may move it. */
    handleComplete: () => {
      if (!shoppingList) return;
      // A template's items are what it is for.
      const mayMove = canMoveItems && shoppingList.status !== 'TEMPLATE';
      if (mayMove && leftToBuy(shoppingList) > 0) setAsksWhereTo(true);
      else completeAsIs(shoppingList);
    },
    unbought: {
      asked: asksWhereTo,
      count: shoppingList ? leftToBuy(shoppingList) : 0,
      lists: listsToMoveTo,
      dismiss: () => setAsksWhereTo(false),
      leave: () => {
        if (shoppingList) completeAsIs(shoppingList);
      },
      moveTo: (picked: { id: string }) => {
        const list = listsToMoveTo.find(({ id }) => id === picked.id);
        if (!shoppingList || !list) return;
        const { id, name, canRemoveItems } = list;
        completeInto(shoppingList, { id, name, canRemoveItems, isNew: false });
      },
      /** The shop carries on under the same name. */
      moveToNew: () => {
        if (!shoppingList) return;
        completeInto(shoppingList, {
          id: generateEntityId(),
          name: shoppingList.name,
          isNew: true,
          canRemoveItems: true,
        });
      },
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
