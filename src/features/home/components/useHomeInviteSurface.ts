import { skipToken, useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { HomeInviteSurfaceDocument } from './useHomeInviteSurface.generated';

/**
 * A home's invites and join code, read online with the replica open: null
 * until the server answers, which offline it cannot.
 */
export function useHomeInviteSurface(homeId: string | null) {
  const { data, error } = useQuery(
    HomeInviteSurfaceDocument,
    homeId
      ? { variables: { homeId }, fetchPolicy: 'cache-and-network' }
      : skipToken,
  );
  // Null is "not answered", which shows no invites and no switch; a failed
  // read is reported here.
  useApolloErrorLogger(HomeInviteSurfaceDocument, error);
  return data?.home ?? null;
}
