import type { ErrorPolicy, WatchQueryFetchPolicy } from '@apollo/client';
import { skipToken, useQuery } from '@apollo/client/react';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { GetHomesDocument } from '#operations/home/home.generated';
import { heldReplica } from '#replica/heldReplica';
import { useUserId } from '#store/useAppStore';
import { useRowHomes } from '../offline/useRowHomes';
import { useDefaultHomeId } from './useDefaultHomeId';

export interface HomesReadOptions {
  skip?: boolean;
  fetchPolicy?: WatchQueryFetchPolicy;
  nextFetchPolicy?: WatchQueryFetchPolicy;
  errorPolicy?: ErrorPolicy;
}

/**
 * The person's homes, as `GetHomes` answers them: from the replica while it
 * is open, which derives each home's default and the viewer's membership,
 * else from Apollo's cache and the server. Every reader of the homes list
 * reads through here.
 */
export function useHomesRead({
  skip = false,
  ...query
}: HomesReadOptions = {}) {
  const onRows = heldReplica() !== null;
  const apollo = useQuery(GetHomesDocument, onRows || skip ? skipToken : query);
  const userId = useUserId() ?? null;
  const defaultHomeId = useDefaultHomeId();
  const offline = useIsApiUnavailable();
  const rows = useRowHomes({
    active: onRows && !skip,
    userId,
    defaultHomeId,
    offline,
  });
  return {
    data: onRows ? rows.data : apollo.data,
    loading: onRows ? rows.loading : apollo.loading,
    error: onRows ? undefined : apollo.error,
    refetch: async () => {
      if (onRows) await rows.refetch();
      else await apollo.refetch();
    },
  };
}
