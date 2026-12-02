import { skipToken, useQuery } from '@apollo/client/react';
import { GetStorageLocationsDocument } from '#features/catalog/graphql/storageLocation.generated';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { heldReplica } from '#replica/heldReplica';
import { useRowStorageLocations } from '../offline/useRowStorageLocations';

/**
 * A home's storage locations, as `GetStorageLocations` answers them: from the
 * replica while it is open, which counts each location's stacks, else from
 * Apollo's cache and the server.
 */
export function useStorageLocationsRead(homeId: string | undefined) {
  const onRows = heldReplica() !== null;
  const offline = useIsApiUnavailable();
  const {
    data: result,
    variables,
    loading,
    error,
    refetch,
  } = useQuery(
    GetStorageLocationsDocument,
    homeId && !onRows
      ? {
          variables: { homeId },
          // `'all'` keeps cached data beside the error. `'ignore'` never sets
          // `error` for either a GraphQL or a transport failure, so the error
          // state could not render.
          errorPolicy: 'all',
        }
      : skipToken,
  );
  const rows = useRowStorageLocations(onRows ? homeId ?? null : null, offline);
  return {
    // `skipToken` keeps the last run's variables AND data, so a result for a
    // previous home is dropped.
    data: onRows ? rows.data : variables.homeId === homeId ? result : undefined,
    loading: onRows ? rows.loading : loading,
    error: onRows ? undefined : error,
    refetch: async () => {
      if (onRows) await rows.refetch();
      else if (homeId) await refetch();
    },
  };
}
