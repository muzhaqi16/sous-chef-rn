import type { WatchQueryFetchPolicy } from '@apollo/client';
import { skipToken, useQuery } from '@apollo/client/react';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { heldReplica } from '#replica/heldReplica';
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
  // `skipToken` keeps the last run's answer: with no home it is another's.
  const read = homeId ? apollo.data : undefined;
  const heldNeeds = home?.dietaryNeeds ?? (notFound ? [] : undefined);
  return {
    needs: onRows
      ? heldNeeds
      : read === undefined
      ? undefined
      : read.home?.dietaryNeeds ?? [],
    loading: onRows
      ? !!homeId && !home && !notFound && !offline
      : apollo.loading,
    error: onRows ? undefined : apollo.error,
    refetch: async () => {
      if (onRows) feedEngine.catchUp();
      else if (homeId) await apollo.refetch();
    },
  };
}
