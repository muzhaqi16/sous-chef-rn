import type { HomeMember, MembershipRole } from '#entities/home/domain/home';
import {
  useHoldsEveryHome,
  useMembershipOf,
  useRolesOf,
} from '#entities/home/homeData';
import { useUserId } from '#store/useAppStore';

/**
 * The signed-in person's membership of `homeId`, live: null with no home,
 * before the home is held, or when they are not a member.
 */
export function useViewerMembership(
  homeId: string | null | undefined,
): HomeMember | null {
  return useMembershipOf(homeId ?? null, useUserId() ?? null);
}

/** The signed-in person's role in each home they belong to. */
export function useViewerHomeRoles(): {
  /** By home id. */
  roles: ReadonlyMap<string, MembershipRole>;
  /** Every home they reach is held, so a role not in `roles` is none. */
  areAllRead: boolean;
} {
  const roles = useRolesOf(useUserId() ?? null);
  return { roles, areAllRead: useHoldsEveryHome() };
}
