import {
  useHeldHome,
  useMembersOf,
  usePantriesOf,
} from '#entities/home/homeData';
import { useHomeInviteSurface } from './useHomeInviteSurface';

// The card shows the first few people; the count says how many there are.
const SHOWN = 5;

/** A listed home's card from the replica's rows, its invites read online. */
export function useHomeCard(homeId: string) {
  const home = useHeldHome(homeId);
  const members = useMembersOf(homeId);
  const pantries = usePantriesOf(homeId);
  const surface = useHomeInviteSurface(homeId);
  if (!home) return null;
  return {
    id: home.id,
    name: home.name,
    members: members.slice(0, SHOWN),
    memberCount: members.length,
    pantryCount: pantries.length,
    invites: (surface?.invites ?? []).slice(0, SHOWN),
  };
}
