import { HOME_MEMBERSHIP_TABLE } from '#entities/home/homeRows.generated';
import { useRowFragment } from '#replica/useRowFragment';
import { HomeMemberCard_MemberFragmentDoc } from './HomeMemberCard.generated';

/** A member's card by id: Apollo's cache, or with the replica open its row. */
export const useHomeMemberCard = (memberId: string) =>
  useRowFragment(HOME_MEMBERSHIP_TABLE, {
    fragment: HomeMemberCard_MemberFragmentDoc,
    fragmentName: 'HomeMemberCard_member',
    id: memberId,
  });
