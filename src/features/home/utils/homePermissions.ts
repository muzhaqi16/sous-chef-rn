import type {
  HomeMember,
  MemberPermission,
  MembershipRole,
} from '#entities/home/domain/home';

/** The viewer's own membership: the role and what it grants. */
export type HomeViewer = Pick<HomeMember, 'role' | MemberPermission>;

const ROLE_RANK: Record<MembershipRole, number> = {
  GUEST: 1,
  MEMBER: 2,
  ADMIN: 3,
  OWNER: 4,
};

const BELOW_OWNER: readonly MembershipRole[] = ['ADMIN', 'MEMBER', 'GUEST'];

/** Editing the home and managing its roster: OWNER/ADMIN outright, below them `canManageHome`. */
export function canManageHome(viewer: HomeViewer | null | undefined): boolean {
  if (!viewer) return false;
  return (
    viewer.role === 'OWNER' || viewer.role === 'ADMIN' || viewer.canManageHome
  );
}

/**
 * Re-roling, re-flagging or removing a member: never oneself or an owner, and
 * below OWNER only someone under the viewer's own role, so a manager can
 * neither reach a peer nor promote themselves.
 */
export function canManageMember(
  viewer: HomeViewer | null | undefined,
  memberRole: MembershipRole,
  isSelf: boolean,
): boolean {
  if (!viewer || !canManageHome(viewer)) return false;
  if (isSelf || memberRole === 'OWNER') return false;
  return (
    viewer.role === 'OWNER' || ROLE_RANK[memberRole] < ROLE_RANK[viewer.role]
  );
}

/** Ownership moves only by transfer, and below OWNER a role must sit under the viewer's own. */
export function getAssignableRoles(
  viewerRole: MembershipRole,
): MembershipRole[] {
  return BELOW_OWNER.filter(
    role => viewerRole === 'OWNER' || ROLE_RANK[role] < ROLE_RANK[viewerRole],
  );
}

/** Below OWNER, switching a flag on for someone else takes holding it. */
export function canGrantFlag(
  viewer: HomeViewer,
  flag: MemberPermission,
): boolean {
  return viewer.role === 'OWNER' || viewer[flag];
}

/**
 * Mirrors the API's invite check: OWNER/ADMIN always may, a MEMBER or GUEST
 * only holding `canInviteOthers`. What may be CONFERRED is at most the
 * inviter's own role: OWNER never, and ADMIN only by the owner, or a member
 * could invite a second address of their own above themselves and escalate.
 */
export function getInvitableRoles(
  userRole: MembershipRole,
  canInviteOthers: boolean,
): MembershipRole[] {
  switch (userRole) {
    case 'GUEST':
      return canInviteOthers ? ['GUEST'] : [];

    case 'MEMBER':
      return canInviteOthers ? ['MEMBER', 'GUEST'] : [];

    case 'ADMIN':
      return ['MEMBER', 'GUEST'];

    case 'OWNER':
      return ['GUEST', 'MEMBER', 'ADMIN'];

    default:
      return [];
  }
}

export function canInviteToHome(
  userRole: MembershipRole,
  canInviteOthers: boolean,
): boolean {
  return getInvitableRoles(userRole, canInviteOthers).length > 0;
}
