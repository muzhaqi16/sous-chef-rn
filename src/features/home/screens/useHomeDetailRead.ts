import { feedEngine } from '#apollo/feed/feedEngine';
import type { HomeDetail } from '#entities/home/domain/home';
import {
  useHeldHome,
  useHomeGone,
  useMembersOf,
} from '#entities/home/homeData';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useDataState } from '#hooks/app/useDataState';
import { useUserId } from '#store/useAppStore';
import { useHomeInviteSurface } from '../components/useHomeInviteSurface';

/**
 * A home's detail from its rows, the join code and invites read online.
 * `inviteSurfaceHeld` is false while that read has not answered, which offline
 * it cannot: the screen then shows neither a join switch nor "no invites".
 */
export function useHomeDetailRead(homeId: string) {
  const viewerId = useUserId() ?? null;
  const offline = useIsApiUnavailable();
  const held = useHeldHome(homeId);
  const members = useMembersOf(homeId);
  const notFound = useHomeGone(homeId);
  const surface = useHomeInviteSurface(homeId);
  const home: HomeDetail | null = held
    ? {
        ...held,
        // Off, none, until the online read answers.
        allowJoinCode: surface?.allowJoinCode ?? false,
        joinCode: surface?.joinCode ?? null,
        joinLink: surface?.joinLink ?? null,
        invites: surface?.invites ?? [],
        myMembership:
          members.find(member => member.userId === viewerId) ?? null,
        members,
      }
    : null;
  const homeState = useDataState({
    loading: !held && !notFound && !offline,
    hasResult: !!held || notFound,
    isEmpty: !held,
  });
  return {
    home,
    homeState,
    inviteSurfaceHeld: surface !== null,
    refetch: async () => {
      feedEngine.catchUp();
    },
  };
}
