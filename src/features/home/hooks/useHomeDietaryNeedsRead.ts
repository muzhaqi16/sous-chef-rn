import type { WatchQueryFetchPolicy } from '@apollo/client';
import { skipToken, useQuery } from '@apollo/client/react';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { heldReplica } from '#replica/localReplica';
import { useRowHome } from '../offline/useRowHome';
import { HomeDietaryNeedsDocument } from './useHomeDietaryNeeds.generated';

/**
 * A home's dietary needs, each sharing member's restrictions: the home row's
 * server-computed column while the replica is open, else the online read.
 * `needs` is undefined until answered: offline, a home not held never is.
 */
export function useHomeDietaryNeedsRead(
  homeId: string | null | undefined,
  fetchPolicy?: WatchQueryFetchPolicy,
) {
  const onRows = heldReplica() !== null;
  const offline = useIsApiUnavailable();
  const apollo = useQuery(
    HomeDietaryNeedsDocument,
    homeId && !onRows
      ? { variables: { homeId }, ...(fetchPolicy ? { fetchPolicy } : {}) }
      : skipToken,
  );
  const { home, notFound } = useRowHome(onRows ? homeId ?? null : null);
  if (onRows) {
    return {
      needs: home?.dietaryNeeds ?? (notFound ? [] : undefined),
      loading: !!homeId && !home && !notFound && !offline,
      error: undefined,
      refetch: async () => {
        feedEngine.catchUp();
      },
    };
  }
  // `skipToken` keeps the last run's answer: with no home it is another's.
  const read = homeId ? apollo.data : undefined;
  return {
    needs: read === undefined ? undefined : read.home?.dietaryNeeds ?? [],
    loading: apollo.loading,
    error: apollo.error,
    refetch: async () => {
      if (homeId) await apollo.refetch();
    },
  };
}
