import { useFragment, useQuery, skipToken } from '@apollo/client/react';
import { feedEngine } from '#apollo/feed/feedEngine';
import { usePreservedQueryData } from '#hooks/apollo/usePreservedQueryData';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useDataState } from '#hooks/data/useDataState';
import { heldReplica } from '#replica/heldReplica';
import { useUserId } from '#store/useAppStore';
import { useHomeInviteSurface } from '../components/useHomeInviteSurface';
import { useRowHome } from '../offline/useRowHome';
import { HomeDetailScreen_HomeFragmentDoc } from './HomeDetailScreen.generated';
import { homeDetailOfRows } from './homeDetailOfRows';
import { GetHomeDocument } from './useHomeDetailManagement.generated';

/**
 * A home's detail: Apollo's read of it, or with the replica open its rows,
 * the join code and invites read online. `inviteSurfaceHeld` is false while
 * that read has not answered, which offline it cannot: the screen then shows
 * neither a join switch nor "no invites".
 */
export function useHomeDetailRead(homeId: string) {
  const onRows = heldReplica() !== null;
  const apollo = useApolloHomeDetail(onRows ? null : homeId);
  const rows = useRowHomeDetail(onRows ? homeId : null);
  return onRows ? rows : apollo;
}

function useApolloHomeDetail(homeId: string | null) {
  const { data, loading, error, refetch } = useQuery(
    GetHomeDocument,
    homeId ? { variables: { homeId } } : skipToken,
  );
  // `errorPolicy: 'ignore'` yields undefined on error, so the last good data is
  // kept. `!complete` shows the loader: partial data renders an owner as a
  // non-owner while `myMembership.role` is absent.
  const homeRef = usePreservedQueryData(data?.home, null, homeId ?? '');
  const { data: unmaskedData, complete } = useFragment({
    fragment: HomeDetailScreen_HomeFragmentDoc,
    fragmentName: 'HomeDetailScreen_home',
    from: homeRef && homeId ? { __typename: 'Home', id: homeId } : null,
  });
  const home = homeRef && complete ? unmaskedData : null;
  // An answer naming no home is not found, never a failed load.
  const homeState = useDataState({
    loading,
    error,
    hasResult: data !== undefined,
    isEmpty: !home,
  });
  return {
    home,
    homeState,
    inviteSurfaceHeld: true,
    refetch: async () => {
      await refetch();
    },
  };
}

function useRowHomeDetail(homeId: string | null) {
  const viewerId = useUserId() ?? null;
  const offline = useIsApiUnavailable();
  const { home: row, members, pantries, notFound } = useRowHome(homeId);
  const surface = useHomeInviteSurface(homeId);
  const home = row
    ? homeDetailOfRows(row, members, pantries, surface, viewerId)
    : null;
  const homeState = useDataState({
    loading: !!homeId && !row && !notFound && !offline,
    error: undefined,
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
