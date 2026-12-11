import type { HomeMember } from '#entities/home/domain/home';
import { useMembersOf } from '#entities/home/homeData';

/** The members of `homeId` the device holds, by membership id. */
export function useHomeMembers(
  homeId: string | null | undefined,
): ReadonlyMap<string, HomeMember> {
  const members = useMembersOf(homeId ?? null);
  return new Map(members.map(member => [member.id, member]));
}
