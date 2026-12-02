import type { WatchQueryFetchPolicy } from '@apollo/client';
import { skipToken, useQuery } from '@apollo/client/react';
import { GetPantryDocument } from '#features/pantry/graphql/pantry.generated';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useToday } from '#hooks/app/useToday';
import { heldReplica } from '#replica/heldReplica';
import { useRowPantry } from '../offline/useRowPantry';

export interface PantryReadOptions {
  itemsFirst?: number;
  storageLocationsFirst?: number;
  fetchPolicy?: WatchQueryFetchPolicy;
}

/**
 * One pantry as `GetPantry` answers it, unfiltered: from the replica while it
 * is open, which holds every stack and counts them on the device, else from
 * Apollo's cache and the server. The pantry screen's own read, with filters
 * and pages, is `usePantryQuery`.
 */
export function usePantryRead(
  pantryId: string | null | undefined,
  { itemsFirst, storageLocationsFirst, fetchPolicy }: PantryReadOptions = {},
) {
  const today = useToday();
  const onRows = heldReplica() !== null;
  const offline = useIsApiUnavailable();
  const id = pantryId?.trim() ? pantryId : null;
  const apollo = useQuery(
    GetPantryDocument,
    id && !onRows
      ? {
          variables: { id, itemsFirst, storageLocationsFirst, today },
          ...(fetchPolicy && { fetchPolicy }),
        }
      : skipToken,
  );
  const rows = useRowPantry({
    pantryId: onRows ? id : null,
    filters: null,
    orderBy: null,
    today,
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
