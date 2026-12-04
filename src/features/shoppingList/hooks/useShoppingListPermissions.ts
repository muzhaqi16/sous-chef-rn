import {
  getShoppingListPermissionsWithOwner,
  type ShoppingListPermissionFlags,
} from '#features/shoppingList/utils/shoppingListPermissions';
import { useRowListPeople } from '#features/shoppingList/offline/useRowListReads';

/** What the caller may do to the list it is showing. */
export interface ShoppingListPermissions extends ShoppingListPermissionFlags {
  /**
   * False while the answer is unknown. Absence is not temporary — the detail
   * query can fail, or the list can come from a cache that never held it — so
   * the flags above stay false rather than falling back to allowed.
   */
  resolved: boolean;
}

const NOTHING_ALLOWED: ShoppingListPermissions = {
  canAddItems: false,
  canRemoveItems: false,
  canEditItems: false,
  canMarkPurchased: false,
  canEditList: false,
  resolved: false,
};

/** The membership shape the permission resolver accepts, without re-declaring it. */
type HomeMembership = Parameters<typeof getShoppingListPermissionsWithOwner>[2];

interface ListDetails {
  id: string;
  homeId?: string | null;
  home?: { myMembership?: HomeMembership } | null;
}

/** What the caller may do to the list, from the list's own rows of its people. */
export function useShoppingListPermissions(
  listDetails: ListDetails | null | undefined,
  userId: string | undefined,
): ShoppingListPermissions {
  const { collaborators, ownership } = useRowListPeople(
    listDetails?.id ?? null,
  );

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
    listDetails.home?.myMembership ?? null,
  );

  return { ...permissions, resolved: true };
}
