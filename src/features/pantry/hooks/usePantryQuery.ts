import { useEffect, useState } from 'react';
import {
  heldFetchPolicy,
  type StandDownOptions,
} from '#hooks/apollo/standDownOptions';
import { skipToken, useQuery } from '@apollo/client/react';
import { logger } from '#utils/environment';
import {
  GetPantryDocument,
  type GetPantryQuery,
} from '#features/pantry/graphql/pantry.generated';
import type {
  PantryItemFilters,
  PantryItemOrder,
} from '#graphql/generated/schemaTypes';
import { useIsLoggedOut } from '#hooks/auth/useIsLoggedOut';
import { usePagination } from '#hooks/utils/usePagination';
import { usePreservedQueryData } from '#hooks/apollo/usePreservedQueryData';
import { usePreservedConnection } from '#hooks/apollo/usePreservedConnection';
import {
  useIsHomeSelectionReady,
  useSetIsPantryQueryComplete,
} from '#store/useAppStore';
import { PAGE_SIZE } from '#features/pantry/constants/pagination';
import { useToday } from '#hooks/app/useToday';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { heldReplica } from '#replica/heldReplica';
import { useRowPantry } from '#features/pantry/offline/useRowPantry';

/** Direct fields the screen-level hooks need; each cell reads itself by id. */
export type PantryListItemNode = NonNullable<
  NonNullable<GetPantryQuery['pantry']>['itemsConnection']['edges'][number]
>['node'];

export type PantryQueryOptions = StandDownOptions;

/**
 * `GetPantry`'s variables. Left at their defaults they are the Pantry screen's
 * client-mode read, which the launch warm-up repeats: a difference in any of
 * them caches a different entry (`useOfflineTabPreloading`).
 */
export function pantryQueryVariables(
  id: string,
  today: string,
  {
    itemsFirst = PAGE_SIZE.MAX,
    itemsFilter,
    itemsOrderBy,
  }: {
    itemsFirst?: number;
    itemsFilter?: PantryItemFilters | null;
    itemsOrderBy?: PantryItemOrder[] | null;
  } = {},
) {
  return {
    id,
    itemsFirst,
    itemsFilter: itemsFilter ?? undefined,
    itemsOrderBy: itemsOrderBy ?? undefined,
    storageLocationsFirst: PAGE_SIZE.COMPACT,
    today,
  };
}

export function usePantryQuery(
  pantryId: string | undefined,
  itemsFilter?: PantryItemFilters | null,
  itemsOrderBy?: PantryItemOrder[] | null,
  // Defaults to the API max so a typical pantry arrives in one page, making
  // client-side sort/filter/search instant.
  itemsFirst: number = PAGE_SIZE.MAX,
  options?: PantryQueryOptions,
) {
  const today = useToday();
  const isLoggedOut = useIsLoggedOut();
  const isHomeSelectionReady = useIsHomeSelectionReady();

  // Explicit validation - only execute query when pantryId is genuinely valid
  // Gate on isHomeSelectionReady to prevent queries with stale IDs after home deletion
  const hasValidPantryId =
    !!pantryId?.trim() && !isLoggedOut && isHomeSelectionReady;

  // Activation latch: startup churn in isHomeSelectionReady/selectedHomeId makes
  // hasValidPantryId flicker, and each skip toggle resets Apollo's fetchPolicy to
  // cache-and-network, firing a duplicate request. Latched per pantryId, released
  // on logout, via adjusting-state-during-render (no ref.current reads).
  const [activatedForId, setActivatedForId] = useState<string | null>(null);

  // Latch: once validation passes for this pantryId, keep the query active
  if (hasValidPantryId && pantryId && activatedForId !== pantryId) {
    setActivatedForId(pantryId);
  }

  // Release: on logout, clear the latch so the query skips
  if (activatedForId && isLoggedOut) {
    setActivatedForId(null);
  }

  // Runs when validation passes OR the latch already holds this pantryId. The
  // latch deliberately does not override `options.skip` — that is the consumer's
  // own decision to stand down.
  const isLatched = activatedForId === pantryId && !!pantryId;
  const shouldSkip =
    (!hasValidPantryId && !isLatched) || options?.skip === true;

  // With the replica open, its rows answer; Apollo's read stands down.
  const onRows = heldReplica() !== null;
  const offline = useIsApiUnavailable();
  const rows = useRowPantry({
    pantryId: onRows && !shouldSkip ? pantryId ?? null : null,
    filters: itemsFilter,
    orderBy: itemsOrderBy,
    today,
    offline,
  });
  const {
    data: result,
    variables,
    loading: apolloLoading,
    error,
    refetch: apolloRefetch,
    observable,
  } = useQuery(
    GetPantryDocument,
    shouldSkip || !pantryId || onRows
      ? skipToken
      : {
          variables: pantryQueryVariables(pantryId, today, {
            itemsFirst,
            itemsFilter,
            itemsOrderBy,
          }),
          ...heldFetchPolicy(options?.fetchPolicy),
          errorPolicy: 'ignore', // Return cached data on network errors
        },
  );
  // `skipToken` keeps the last run's variables AND data: a switch to a pantry
  // that is not yet queried must not serve the previous pantry's result.
  const data = onRows
    ? rows.data
    : variables.id === pantryId
    ? result
    : undefined;
  const loading = onRows ? rows.loading : apolloLoading;
  const refetch = onRows ? rows.refetch : apolloRefetch;

  const pantry = data?.pantry;

  // Preserve the connections BEFORE extracting nodes: under `errorPolicy:
  // 'ignore'` a transient failure surfaces `data === undefined` even though the
  // persisted cache holds the items, and extracting first flattens that to `[]`,
  // wiping list, count and pagination state.
  const itemsKey = JSON.stringify([
    pantryId ?? null,
    itemsFilter ?? null,
    itemsOrderBy ?? null,
  ]);
  const items = usePreservedConnection(pantry?.itemsConnection, itemsKey);
  const storageLocations = usePreservedConnection(
    pantry?.home.storageLocationsConnection,
    pantryId ?? '',
  );

  const pantryItems = items.nodes;

  // Pagination using generic utility hook
  const { hasMore, loadMore, isLoadingMore } = usePagination({
    pageInfo: items.pageInfo,
    loading,
    itemCount: pantryItems.length,
    observable,
    fetchMoreVariables: {
      id: pantryId,
      itemsOrderBy: itemsOrderBy ?? undefined,
    },
    cursorVariableName: 'itemsCursor',
    // A cursor restored from device storage can outlive the encoding that made
    // it; re-reading page one is the only way forward when the server refuses.
    restart: refetch,
  });

  const pantryStorageLocations = storageLocations.nodes;

  const stats = usePreservedQueryData(
    pantry?.stats ?? undefined,
    null,
    pantryId ?? '',
  );
  const totalCount = items.totalCount ?? 0;

  const setIsPantryQueryComplete = useSetIsPantryQueryComplete();

  // Signals useDataPreloading that GetPantry has settled; resets on logout /
  // home switch so the gate re-arms when pantry queries restart.
  useEffect(() => {
    if (!loading && hasValidPantryId) {
      setIsPantryQueryComplete(true);
    }
    if (!hasValidPantryId) {
      setIsPantryQueryComplete(false);
    }
  }, [loading, hasValidPantryId, setIsPantryQueryComplete]);

  // DEV: log when pagination state changes for diagnosing blank frames / footer reappearance
  useEffect(() => {
    if (__DEV__) {
      logger.debug(
        `📊 [Pantry] hasMore=${hasMore} totalCount=${totalCount} items=${pantryItems.length}`,
      );
    }
  }, [hasMore, totalCount, pantryItems.length]);

  return {
    state: {
      pantryItems,
      pantryStorageLocations,
      stats,
      totalCount,
      loading,
      error,
      // `errorPolicy: 'ignore'` leaves `data === undefined` on failure, but a
      // preserved connection still counts as an answer — hence not `!!data`.
      hasResult: data !== undefined || items.pageInfo !== undefined,
      // No pantry to ask about yet — the same predicate that selects `skipToken`,
      // so a screen classifying this cannot mistake "not asked" for "failed".
      skipped: shouldSkip,
      hasMore,
      isLoadingMore,
    },
    actions: {
      // A query skipped from mount has no variables, so a refetch would send none.
      refetch: () => (shouldSkip ? Promise.resolve() : refetch()),
      loadMore,
    },
  };
}
