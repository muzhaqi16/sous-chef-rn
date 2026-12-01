import { useFragment } from '@apollo/client/react';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import {
  ShoppingListCollaboratorFragmentDoc,
  ShoppingListOwnershipFragmentDoc,
} from '#features/shoppingList/graphql/shoppingListFragments.generated';
import {
  getShoppingListPermissionsWithOwner,
  type ShoppingListPermissionFlags,
} from '#features/shoppingList/utils/shoppingListPermissions';
import { heldReplica } from '#replica/localReplica';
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
  collaboratorsConnection?: { edges: { node: { id: string } }[] } | null;
  ownerships?: readonly { id: string }[] | null;
  home?: { myMembership?: HomeMembership } | null;
}

/**
 * Reads the collaborator and ownership fragments live, then derives the
 * permissions from them: a role change edits only those entities. Reads by
 * CACHE KEY (`{ __typename, id }`), since `listDetails` may be a plain object;
 * with the replica open, from the list's own rows there.
 */
export function useShoppingListPermissions(
  listDetails: ListDetails | null | undefined,
  userId: string | undefined,
): ShoppingListPermissions {
  const onRows = heldReplica() !== null;
  const rows = useRowListPeople(onRows ? listDetails?.id ?? null : null);
  const collaboratorNodes = useFragmentList({
    fragment: ShoppingListCollaboratorFragmentDoc,
    fragmentName: 'ShoppingListCollaboratorFragment',
    from: onRows
      ? []
      : listDetails?.collaboratorsConnection?.edges.map(e => ({
          __typename: 'ShoppingListCollaborator',
          id: e.node.id,
        })) ?? [],
  });

  const ownershipRef = onRows ? undefined : listDetails?.ownerships?.[0];
  const ownership = useFragment({
    fragment: ShoppingListOwnershipFragmentDoc,
    fragmentName: 'ShoppingListOwnershipFragment',
    from: ownershipRef
      ? { __typename: 'ShoppingListOwnership', id: ownershipRef.id }
      : null,
  });

  if (!listDetails) return NOTHING_ALLOWED;

  const permissions = getShoppingListPermissionsWithOwner(
    {
      homeId: listDetails.homeId,
      collaboratorsConnection: {
        edges: (onRows ? rows.collaborators : collaboratorNodes).map(node => ({
          node,
        })),
      },
      ownership: onRows
        ? rows.ownership
        : ownership.complete
        ? ownership.data
        : null,
    },
    userId,
    listDetails.home?.myMembership ?? null,
  );

  return { ...permissions, resolved: true };
}
