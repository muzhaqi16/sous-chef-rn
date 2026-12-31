import {
  getShoppingListPermissionsWithOwner,
  type ShoppingListPermissionFlags,
} from '#features/shoppingList/domain/shoppingListPermissions';
import { useRowListPeople } from '#features/shoppingList/offline/useRowListReads';
import {
  isInArchive,
  type ListStatus,
} from '#entities/shoppingList/domain/shoppingList';
import { useViewerMembership } from '#features/home/hooks/useViewerMembership';

/** What the caller may do to the list it is showing. */
export interface ShoppingListPermissions extends ShoppingListPermissionFlags {
  /**
   * False while the answer is unknown. Absence is not temporary — the detail
   * query can fail, or the list can come from a cache that never held it — so
   * the flags above stay false rather than falling back to allowed.
   */
  resolved: boolean;
  /** The list is completed or archived: nothing is added until it is restored. */
  inArchive: boolean;
}

const NOTHING_ALLOWED: ShoppingListPermissions = {
  canAddItems: false,
  canRemoveItems: false,
  canEditItems: false,
  canMarkPurchased: false,
  canEditList: false,
  resolved: false,
  inArchive: false,
};

interface ListDetails {
  id: string;
  homeId?: string | null;
  status?: ListStatus;
}

/**
 * What the caller may do to the list, from the list's own rows of its people
 * and the caller's membership of its home.
 */
export function useShoppingListPermissions(
  listDetails: ListDetails | null | undefined,
  userId: string | undefined,
): ShoppingListPermissions {
  const { collaborators, ownership } = useRowListPeople(
    listDetails?.id ?? null,
  );
  const membership = useViewerMembership(listDetails?.homeId);

  if (!listDetails) return NOTHING_ALLOWED;

  const permissions = getShoppingListPermissionsWithOwner(
    {
      homeId: listDetails.homeId,
      collaboratorsConnection: {
        edges: collaborators.map(node => ({ node })),
      },
      ownership,
    },
    userId,
    membership,
  );

  const { status } = listDetails;
  return {
    ...permissions,
    resolved: true,
    inArchive: status !== undefined && isInArchive({ status }),
  };
}
