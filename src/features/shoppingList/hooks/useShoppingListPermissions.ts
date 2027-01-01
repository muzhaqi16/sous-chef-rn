import {
  getShoppingListPermissionsWithOwner,
  mayPutAway,
  NO_PERMISSIONS,
  permissionsInArchive,
  type ShoppingListPermissionFlags,
} from '#features/shoppingList/domain/shoppingListPermissions';
import { useRowListPeople } from '#features/shoppingList/offline/useRowListReads';
import {
  isInArchive,
  type ListStatus,
} from '#entities/shoppingList/domain/shoppingList';
import { useViewerMembership } from '#features/home/hooks/useViewerMembership';

/** What the caller may do to the list it is showing, as it is now. */
export interface ShoppingListPermissions extends ShoppingListPermissionFlags {
  /** Bought food still goes to the pantry from a completed or archived list. */
  canPutAway: boolean;
  /** What they may do once it is restored; the same while it is in use. */
  whenRestored: ShoppingListPermissionFlags;
  /**
   * False while the answer is unknown. Absence is not temporary — the detail
   * query can fail, or the list can come from a cache that never held it — so
   * the flags above stay false rather than falling back to allowed.
   */
  resolved: boolean;
  /** The list is completed or archived: its items change once it is restored. */
  inArchive: boolean;
}

const NOTHING_ALLOWED: ShoppingListPermissions = {
  ...NO_PERMISSIONS,
  canPutAway: false,
  whenRestored: NO_PERMISSIONS,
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

  const whenRestored = getShoppingListPermissionsWithOwner(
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
  const inArchive = status !== undefined && isInArchive({ status });
  return {
    ...(inArchive ? permissionsInArchive(whenRestored) : whenRestored),
    canPutAway: mayPutAway(whenRestored),
    whenRestored,
    resolved: true,
    inArchive,
  };
}
