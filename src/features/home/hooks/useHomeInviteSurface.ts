import { skipToken, useQuery } from '@apollo/client/react';
import { HomeInviteSurfaceDocument } from './useHomeInviteSurface.generated';

/**
 * A home's invites and join code, read online with the replica open: null
 * until the server answers, which offline it cannot.
 */
export function useHomeInviteSurface(homeId: string | null) {
  const { data } = useQuery(
    HomeInviteSurfaceDocument,
    homeId
      ? { variables: { homeId }, fetchPolicy: 'cache-and-network' }
      : skipToken,
  );
  return data?.home ?? null;
}
