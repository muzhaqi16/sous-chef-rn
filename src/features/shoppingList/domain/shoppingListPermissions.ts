import type {
  CollaboratorRole,
  CollaboratorStatus,
  ListCollaborator,
} from '#entities/shoppingList/domain/collaborator';
import type { MembershipRole } from '#entities/home/domain/home';

/**
 * What the caller may do to a shopping list and its items
 */
export interface ShoppingListPermissionFlags {
  canAddItems: boolean;
  canRemoveItems: boolean;
  canEditItems: boolean;
  canMarkPurchased: boolean;
  /** The list's own details (name, store): the API's EDIT, not EDIT_ITEMS. */
  canEditList: boolean;
}

/**
 * Home membership shape (from HomeDisplayFragment.myMembership)
 */
interface HomeMembership {
  role: MembershipRole;
}

/** A collaborator's row, as far as what it may do. */
interface Collaborator {
  collaboratorId?: string | null;
  collaborator?: { id: string } | null;
  status?: CollaboratorStatus;
  role?: CollaboratorRole;
  canEdit?: boolean;
  canAddItems?: boolean;
  canRemoveItems?: boolean;
  canEditItems?: boolean;
  canMarkPurchased?: boolean;
}

/**
 * Shopping list data shape needed for permission calculation
 */
interface ShoppingListData {
  homeId?: string | null;
  collaboratorsConnection?: {
    edges?: Array<{ node?: Collaborator | null } | null> | null;
  } | null;
}

/**
 * Default permissions - no access
 */
export const NO_PERMISSIONS: ShoppingListPermissionFlags = {
  canAddItems: false,
  canRemoveItems: false,
  canEditItems: false,
  canMarkPurchased: false,
  canEditList: false,
};

/**
 * Full permissions - all access
 */
const FULL_PERMISSIONS: ShoppingListPermissionFlags = {
  canAddItems: true,
  canRemoveItems: true,
  canEditItems: true,
  canMarkPurchased: true,
  canEditList: true,
};

/**
 * Guest permissions - mark purchased only
 */
const GUEST_PERMISSIONS: ShoppingListPermissionFlags = {
  canAddItems: false,
  canRemoveItems: false,
  canEditItems: false,
  canMarkPurchased: true,
  canEditList: false,
};

/**
 * Find the current user's collaborator from the collaborators connection
 */
function findMyCollaborator(
  collaboratorsConnection: ShoppingListData['collaboratorsConnection'],
  userId?: string,
): Collaborator | null {
  if (!collaboratorsConnection?.edges || !userId) {
    return null;
  }

  for (const edge of collaboratorsConnection.edges) {
    if (!edge?.node) continue;
    const collab = edge.node;

    // Match by collaborator.id or collaboratorId
    if (
      collab.collaborator?.id === userId ||
      collab.collaboratorId === userId
    ) {
      // Only return if status is ACTIVE
      if (collab.status === 'ACTIVE') {
        return collab;
      }
    }
  }

  return null;
}

/**
 * A home list follows the member's role alone: the membership's flags grant
 * the home's pantries, and the API reads none of them for a list.
 */
function getHomePermissions(
  membership: HomeMembership,
): ShoppingListPermissionFlags {
  return membership.role === 'GUEST' ? GUEST_PERMISSIONS : FULL_PERMISSIONS;
}

/** For personal lists (no homeId). */
function getCollaboratorPermissions(
  collaborator: Collaborator,
): ShoppingListPermissionFlags {
  return {
    canAddItems: collaborator.canAddItems ?? false,
    canRemoveItems: collaborator.canRemoveItems ?? false,
    canEditItems: collaborator.canEditItems ?? false,
    canMarkPurchased: collaborator.canMarkPurchased ?? false,
    // Below OWNER the API reads `canEdit` at every role.
    canEditList:
      collaborator.role === 'OWNER' || (collaborator.canEdit ?? false),
  };
}

/**
 * Home membership when the list has a `homeId`, collaborator permissions
 * otherwise. `homeMembership` is required for a home-linked list.
 */
export function getShoppingListPermissions(
  shoppingList: ShoppingListData,
  userId?: string,
  homeMembership?: HomeMembership | null,
): ShoppingListPermissionFlags {
  // If list is linked to a home, use home membership permissions
  if (shoppingList.homeId) {
    if (!homeMembership) {
      // User is not a member of the home - no permissions
      return NO_PERMISSIONS;
    }
    return getHomePermissions(homeMembership);
  }

  // For personal lists (no homeId), use collaborator permissions
  const collaborator = findMyCollaborator(
    shoppingList.collaboratorsConnection,
    userId,
  );
  if (collaborator) {
    return getCollaboratorPermissions(collaborator);
  }

  // No collaborator found - this shouldn't happen for valid access
  // Return no permissions as a safety measure
  return NO_PERMISSIONS;
}

/**
 * Two ids, compared. NOT exported and NOT named `isShoppingListOwner`: the
 * public answer to that question is `ownershipHelpers.isShoppingListOwner`,
 * which searches the `ownerships` ARRAY. Two exports under one name is how a
 * caller reaches for the wrong arity and gets `false` for a real owner.
 */
function isOwnerId(ownerId?: string | null, userId?: string): boolean {
  return !!ownerId && !!userId && ownerId === userId;
}

/**
 * Get permissions for a shopping list, accounting for ownership
 * Owners always get full permissions regardless of other settings
 */
export function getShoppingListPermissionsWithOwner(
  shoppingList: ShoppingListData & { ownership?: { userId?: string } | null },
  userId?: string,
  homeMembership?: HomeMembership | null,
): ShoppingListPermissionFlags {
  // Owners always have full permissions
  if (isOwnerId(shoppingList.ownership?.userId, userId)) {
    return FULL_PERMISSIONS;
  }

  return getShoppingListPermissions(shoppingList, userId, homeMembership);
}

/** A right over a list's items, as against the list itself. */
export type ItemRight = Exclude<
  keyof ShoppingListPermissionFlags,
  'canEditList'
>;

/**
 * A completed or archived list is the record of a shop that is over: its items
 * stay as they are, and whoever may edit it can restore it.
 */
export const permissionsInArchive = (
  whenRestored: ShoppingListPermissionFlags,
): ShoppingListPermissionFlags => ({
  ...NO_PERMISSIONS,
  canEditList: whenRestored.canEditList,
});

/** Putting a bought line away takes it off its list and stocks a pantry. */
export const mayPutAway = ({
  canEditItems,
  canRemoveItems,
}: ShoppingListPermissionFlags): boolean => canEditItems && canRemoveItems;

type CollaboratorFlag =
  | 'canEdit'
  | 'canAddItems'
  | 'canRemoveItems'
  | 'canEditItems'
  | 'canMarkPurchased'
  | 'canInviteOthers';

/** The inviting collaborator's own row. */
export interface CollaboratorInviter extends Record<CollaboratorFlag, boolean> {
  role: CollaboratorRole;
}

const EVERY_FLAG: readonly CollaboratorFlag[] = [
  'canEdit',
  'canAddItems',
  'canRemoveItems',
  'canEditItems',
  'canMarkPurchased',
  'canInviteOthers',
];

/** The flags the API gives an invite of each role (`getPermissionsForRole`). */
const ROLE_FLAGS: Record<CollaboratorRole, readonly CollaboratorFlag[]> = {
  OWNER: EVERY_FLAG,
  ADMIN: EVERY_FLAG,
  EDITOR: EVERY_FLAG.filter(flag => flag !== 'canInviteOthers'),
  CONTRIBUTOR: ['canAddItems', 'canEditItems', 'canMarkPurchased'],
  SHOPPER: ['canMarkPurchased'],
  VIEWER: [],
};

/** What a role allows on a list, as its description states it. */
export type ListRight = 'canView' | Exclude<CollaboratorFlag, 'canEdit'>;

const LIST_RIGHTS: readonly ListRight[] = [
  'canView',
  'canAddItems',
  'canEditItems',
  'canRemoveItems',
  'canMarkPurchased',
  'canInviteOthers',
];

/** Every right, those `role` grants first. */
export function roleRights(
  role: CollaboratorRole,
): { right: ListRight; isGranted: boolean }[] {
  const rights = LIST_RIGHTS.map(right => ({
    right,
    // Every role reads the list.
    isGranted: right === 'canView' || ROLE_FLAGS[role].includes(right),
  }));
  return [
    ...rights.filter(({ isGranted }) => isGranted),
    ...rights.filter(({ isGranted }) => !isGranted),
  ];
}

/** The roles an invite can carry: a list is never shared as its owner. */
export const INVITE_ROLES: readonly CollaboratorRole[] = [
  'VIEWER',
  'SHOPPER',
  'CONTRIBUTOR',
  'EDITOR',
  'ADMIN',
];

// SHOPPER ranks with VIEWER: what it adds is the canMarkPurchased flag.
const ROLE_RANK: Record<CollaboratorRole, number> = {
  VIEWER: 1,
  SHOPPER: 1,
  CONTRIBUTOR: 2,
  EDITOR: 3,
  ADMIN: 4,
  OWNER: 5,
};

/**
 * The roles a collaborator may invite to a personal list, as the API decides:
 * holding `canInviteOthers`, at most their own role, and only a role whose
 * flags they all hold. The list's owner has no row and is unconstrained.
 */
export function getInvitableCollaboratorRoles(
  inviter: CollaboratorInviter,
  roles: readonly CollaboratorRole[],
): CollaboratorRole[] {
  if (!inviter.canInviteOthers) return [];
  return roles.filter(
    role =>
      ROLE_RANK[role] <= ROLE_RANK[inviter.role] &&
      ROLE_FLAGS[role].every(flag => inviter[flag]),
  );
}

/** Sharing is the owner's; a collaborator invites only as far as their own row allows. */
export function invitableRoles(
  isOwner: boolean,
  self: ListCollaborator | undefined,
): readonly CollaboratorRole[] {
  if (isOwner) return INVITE_ROLES;
  if (self?.status !== 'ACTIVE') return [];
  return getInvitableCollaboratorRoles(self, INVITE_ROLES);
}

/** The role an invite starts on, of those the viewer may give. */
export function firstInviteRole(
  roles: readonly CollaboratorRole[],
): CollaboratorRole {
  return roles.includes('CONTRIBUTOR') ? 'CONTRIBUTOR' : roles[0] ?? 'VIEWER';
}

/** The viewer's own row among a list's collaborators. */
export function ownCollaborator(
  collaborators: readonly ListCollaborator[],
  viewer: { id: string; email?: string | null } | null | undefined,
): ListCollaborator | undefined {
  if (!viewer) return undefined;
  // An invite names only an address. Two missing ones are not a match, which
  // would take someone else's row for the viewer's.
  return collaborators.find(
    ({ email, collaboratorId }) =>
      (!!viewer.email && email === viewer.email) ||
      collaboratorId === viewer.id,
  );
}

/**
 * Whether the viewer may remove a member: the list's owner may, except an
 * owner, themselves (they leave instead) and a home's member, who goes with
 * the home.
 */
export function canRemoveCollaborator({
  viewerManages,
  isHomeLinked,
  isOwner,
  isSelf,
}: {
  viewerManages: boolean;
  isHomeLinked: boolean;
  isOwner: boolean;
  isSelf: boolean;
}): boolean {
  return viewerManages && !isHomeLinked && !isOwner && !isSelf;
}

/** Whether the viewer may leave a list: not its owner, nor a home's member. */
export function canLeaveList({
  self,
  isOwner,
  isHomeLinked,
}: {
  self: ListCollaborator | undefined;
  isOwner: boolean;
  isHomeLinked: boolean;
}): boolean {
  return !!self && !isOwner && !isHomeLinked;
}

/**
 * Deleting a list, as the API decides: its owner, and on a home's list the
 * home's OWNER and ADMINs.
 */
export function canDeleteShoppingList(
  isOwner: boolean,
  homeRole: MembershipRole | null | undefined,
): boolean {
  return isOwner || homeRole === 'OWNER' || homeRole === 'ADMIN';
}
