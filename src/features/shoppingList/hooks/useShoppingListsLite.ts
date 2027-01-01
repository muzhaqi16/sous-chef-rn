import type { ListSummary } from '#entities/shoppingList/domain/shoppingList';
import { useViewerHomeRoles } from '#features/home/hooks/useViewerMembership';
import { getShoppingListPermissionsWithOwner } from '#features/shoppingList/domain/shoppingListPermissions';
import {
  useRowCollaborations,
  useRowShoppingLists,
} from '#features/shoppingList/offline/useRowListReads';
import { useDataState } from '#hooks/app/useDataState';
import { useTranslation } from '#i18n';
import { useUserId } from '#store/useAppStore';

/**
 * The lists the device holds, without their items, for other features' pickers.
 * The archived ones are left out: nothing new goes to them. `addRefusal` says
 * why the person can't add to one; it is left out of one they can, and of one
 * in a home whose members are not read yet, where `canRemoveItems` holds too.
 */
export function useShoppingListsLite({
  skip = false,
}: { skip?: boolean } = {}) {
  const { t } = useTranslation('shoppingList');
  const { lists, held, loading, refetch } = useRowShoppingLists(!skip);
  const viewerId = useUserId();
  const { roles, areAllRead } = useViewerHomeRoles();
  const collaborations = useRowCollaborations(skip ? undefined : viewerId);
  const state = useDataState({
    loading,
    error: undefined,
    hasResult: held || lists.length > 0,
    isEmpty: lists.length === 0,
    skipped: skip,
  });

  const rightsOver = (list: ListSummary) => {
    const role = list.homeId ? roles.get(list.homeId) : undefined;
    const [ownership] = list.ownerships;
    const { canAddItems, canRemoveItems } = getShoppingListPermissionsWithOwner(
      {
        homeId: list.homeId,
        collaboratorsConnection: {
          edges: [{ node: collaborations.get(list.id) }],
        },
        ownership,
      },
      viewerId,
      role && { role },
    );
    const isRoleUnknown = !!list.homeId && !role && !areAllRead;
    return {
      canRemoveItems: canRemoveItems || isRoleUnknown,
      addRefusal:
        canAddItems || isRoleUnknown
          ? undefined
          : t('shoppingListPicker.noAddPermission', { listName: list.name }),
    };
  };

  return {
    lists: lists.map(list => ({ ...list, ...rightsOver(list) })),
    loading,
    state,
    refetch,
  };
}
