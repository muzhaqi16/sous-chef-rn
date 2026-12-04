import { useHomeInviteSurface } from './useHomeInviteSurface';
import { useRowHome } from '../offline/useRowHome';

// The card shows the first few people; the count says how many there are.
const SHOWN = 5;

/** A listed home's card from the replica's rows, its invites read online. */
export function useHomeCard(homeId: string) {
  const { home, members, pantries } = useRowHome(homeId);
  const surface = useHomeInviteSurface(homeId);
  if (!home) return null;
  return {
    id: home.id,
    name: home.name,
    members: members.slice(0, SHOWN),
    memberCount: members.length,
    pantryCount: pantries.length,
    invites: (surface?.invitesConnection.edges ?? [])
      .slice(0, SHOWN)
      .map(({ node }) => node),
  };
}
