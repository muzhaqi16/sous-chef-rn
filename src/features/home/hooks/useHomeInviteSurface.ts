import { skipToken, useQuery } from '@apollo/client/react';
import type { HomeInviteSurface } from '#entities/home/domain/home';
import { inviteStatusAt } from '#entities/home/domain/inviteStatus';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { HomeInviteSurfaceDocument } from './useHomeInviteSurface.generated';

/**
 * A home's invites and join code, read online with the replica open: null
 * until the server answers, which offline it cannot.
 */
export function useHomeInviteSurface(
  homeId: string | null,
): HomeInviteSurface | null {
  const { data, error } = useQuery(
    HomeInviteSurfaceDocument,
    homeId
      ? { variables: { homeId }, fetchPolicy: 'cache-and-network' }
      : skipToken,
  );
  // Null is "not answered", which shows no invites and no switch; a failed
  // read is reported here.
  useApolloErrorLogger(HomeInviteSurfaceDocument, error);
  const home = data?.home;
  if (!home) return null;
  return {
    isJoinLinkEnabled: home.isJoinLinkEnabled,
    joinCode: home.joinCode ?? null,
    joinLink: home.joinLink?.universal ?? null,
    invites: home.invitesConnection.edges.map(({ node }) => ({
      id: node.id,
      email: node.email,
      recipientName: node.recipientName ?? null,
      status: inviteStatusAt(node),
      inviterId: node.inviter?.id ?? null,
    })),
  };
}
