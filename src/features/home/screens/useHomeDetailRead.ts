import { feedEngine } from '#apollo/feed/feedEngine';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useDataState } from '#hooks/data/useDataState';
import { useUserId } from '#store/useAppStore';
import { useHomeInviteSurface } from '../components/useHomeInviteSurface';
import { useRowHome } from '../offline/useRowHome';
import { homeDetailOfRows } from './homeDetailOfRows';

/**
 * A home's detail from its rows, the join code and invites read online.
 * `inviteSurfaceHeld` is false while that read has not answered, which offline
 * it cannot: the screen then shows neither a join switch nor "no invites".
 */
export function useHomeDetailRead(homeId: string) {
  const viewerId = useUserId() ?? null;
  const offline = useIsApiUnavailable();
  const { home: row, members, pantries, notFound } = useRowHome(homeId);
  const surface = useHomeInviteSurface(homeId);
  const home = row
    ? homeDetailOfRows(row, members, pantries, surface, viewerId)
    : null;
  const homeState = useDataState({
    loading: !row && !notFound && !offline,
    hasResult: !!row || notFound,
    isEmpty: !row,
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
