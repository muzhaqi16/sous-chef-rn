import type { HomeMembershipRow } from '#entities/home/homeRows.generated';
import { useRowHomeMembers } from '../offline/useRowHome';

/** The memberships of `homeId` the replica holds, by membership id. */
export function useHomeMembers(
  homeId: string | null | undefined,
): ReadonlyMap<string, HomeMembershipRow> {
  const members = useRowHomeMembers(homeId ?? null);
  return new Map(members.map(member => [member.id, member]));
}
