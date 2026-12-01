import { useFragment } from '@apollo/client/react';
import type { HomeMembershipRow } from '#entities/home/homeRows.generated';
import type { PantryRow } from '#entities/pantryItem/pantryRows.generated';
import { heldReplica } from '#replica/localReplica';
import { useHomeInviteSurface } from '../hooks/useHomeInviteSurface';
import { useRowHome } from '../offline/useRowHome';
import {
  HomeCard_HomeFragmentDoc,
  type HomeCard_HomeFragment,
} from './HomeCard.generated';

type InviteSurface = ReturnType<typeof useHomeInviteSurface>;

// The card shows the first few people; the count says how many there are.
const SHOWN = 5;

/** A listed home's card from the replica's rows, its invites read online. */
const cardOf = (
  home: { id: string; name: string },
  members: readonly HomeMembershipRow[],
  pantries: readonly PantryRow[],
  surface: InviteSurface,
): HomeCard_HomeFragment => {
  const invites = surface?.invitesConnection.edges ?? [];
  return {
    __typename: 'Home',
    id: home.id,
    name: home.name,
    membersConnection: {
      __typename: 'MembershipConnection',
      totalCount: members.length,
      edges: members.slice(0, SHOWN).map(member => ({
        __typename: 'MembershipEdge',
        node: {
          __typename: 'Membership',
          id: member.id,
          role: member.role,
          userId: member.userId,
          displayName: member.displayName,
          user: {
            __typename: 'User',
            id: member.user.id,
            displayName: member.user.displayName,
          },
        },
      })),
      pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
    },
    invitesConnection: {
      __typename: 'HomeInviteConnection',
      totalCount: surface?.invitesConnection.totalCount ?? 0,
      edges: invites.slice(0, SHOWN).map(({ node }) => ({
        __typename: 'HomeInviteEdge',
        node: {
          __typename: 'HomeInvite',
          id: node.id,
          email: node.email,
          recipientName: node.recipientName,
          status: node.status,
        },
      })),
      pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
    },
    pantriesConnection: {
      __typename: 'PantryConnection',
      totalCount: pantries.length,
    },
  };
};

/**
 * A listed home's card: its own fragment from Apollo's cache, or with the
 * replica open its rows, the invites read online.
 */
export function useHomeCard(homeId: string) {
  const onRows = heldReplica() !== null;
  const apollo = useFragment({
    fragment: HomeCard_HomeFragmentDoc,
    fragmentName: 'HomeCard_home',
    from: onRows ? null : { __typename: 'Home', id: homeId },
  });
  const rows = useRowHome(onRows ? homeId : null);
  const surface = useHomeInviteSurface(onRows ? homeId : null);
  if (!onRows) {
    return {
      home: apollo.complete ? apollo.data : null,
      missing: apollo.missing,
    };
  }
  return {
    home: rows.home
      ? cardOf(rows.home, rows.members, rows.pantries, surface)
      : null,
    missing: undefined,
  };
}
