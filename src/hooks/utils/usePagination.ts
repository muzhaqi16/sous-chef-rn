import { useRef, useEffect, useEffectEvent, useState } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { refusalOf } from '#apollo/utils/refusal';
import { errorService } from '#services/errorService';
import { logger } from '#utils/environment';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { fetchPage, type PagedQuery } from '#hooks/utils/fetchPage';
import type { PaginationState } from '#hooks/utils/types';
import { useStore } from '#store';
import { isApiUnavailable } from '#store/slices/networkSlice';

/**
 * Configuration for pagination from normalized data
 */
export interface PaginationConfig {
  /** Page info with hasNextPage and endCursor */
  pageInfo?: {
    hasNextPage?: boolean;
    endCursor?: string | null | undefined;
  };
  /** Whether the query is currently loading */
  loading: boolean;
  /** Current number of items (to determine if loading more) */
  itemCount: number;
  /** The list's query: `observable` from its `useQuery`. */
  observable: PagedQuery;
  /** Additional variables a page needs beyond the list's own. */
  fetchMoreVariables?: Record<string, unknown>;
  /** Name of the cursor variable (default: 'cursor') */
  cursorVariableName?: string;
  /**
   * Re-read the collection from its FIRST page. Called when the server refuses
   * the stored cursor (a `staleCursor` refusal), which strands the list
   * otherwise. Without one the refusal is only reported.
   */
  restart?: () => Promise<unknown>;
}

export interface UsePaginationReturn extends PaginationState {
  loadMore: () => Promise<void>;
  /** Whether the last loadMore call failed; offline is not a failure. */
  loadMoreError: boolean;
}

const offlineNow = () => isApiUnavailable(useStore.getState());

/**
 * Cursor pagination for any Apollo connection query exposing `pageInfo`. Only
 * the server holds the next page, so offline the list stays as it is, the
 * footer says why, and the page loads once the server can answer.
 */
export function usePagination(config: PaginationConfig): UsePaginationReturn {
  const {
    pageInfo,
    loading,
    observable,
    fetchMoreVariables = {},
    cursorVariableName = 'cursor',
    restart,
  } = config;

  const client = useApolloClient();
  const offline = useIsApiUnavailable();
  const pageOwed = useRef(false);
  const hasMore = pageInfo?.hasNextPage ?? false;
  const endCursor = pageInfo?.endCursor;

  // Serialization-compared, so an inline `fetchMoreVariables` object does not
  // recreate `loadMore` on every render.
  const fetchMoreVariablesRef = useRef(fetchMoreVariables);
  const serialized = JSON.stringify(fetchMoreVariables);
  const prevSerializedRef = useRef(serialized);
  useEffect(() => {
    if (prevSerializedRef.current !== serialized) {
      prevSerializedRef.current = serialized;
      fetchMoreVariablesRef.current = fetchMoreVariables;
    }
  });

  // Guards against two rapid `onEndReached` calls both reading `isFetchingMore`
  // as false before React batches the state update.
  const isFetchingMoreRef = useRef(false);
  const [isFetchingMore, setIsFetchingMore] = useState(false);
  // Counted, as a page that answers at once sets and clears `isFetchingMore` in
  // one render, and an effect on it alone would never release the guard.
  const [pagesSettled, setPagesSettled] = useState(0);
  const [loadMoreError, setLoadMoreError] = useState(false);

  // Released one frame AFTER the commit that appended the page. Clearing it in
  // that commit's effect phase re-opens `loadMore` while the page is still
  // mounting, and `endCursor` has already advanced — so the next `onEndReached`
  // of a fling starts page N+1 and two pages land together. The extra frame also
  // guarantees a render has published the new hasMore/endCursor first.
  useEffect(() => {
    if (isFetchingMore) return;
    const handle = requestAnimationFrame(() => {
      isFetchingMoreRef.current = false;
    });
    return () => cancelAnimationFrame(handle);
  }, [isFetchingMore, pagesSettled]);

  const loadMore = async () => {
    // Don't load if:
    // - No more items to load
    // - Already loading
    // - No cursor available
    // - Already fetching more (ref checked synchronously)
    if (!hasMore || loading || !endCursor || isFetchingMoreRef.current) {
      if (__DEV__) {
        logger.debug(
          `📊 [Pagination] loadMore guarded: hasMore=${hasMore} loading=${loading} cursor=${!!endCursor} fetching=${
            isFetchingMoreRef.current
          }`,
        );
      }
      return;
    }

    if (offlineNow()) {
      pageOwed.current = true;
      return;
    }

    isFetchingMoreRef.current = true;
    setIsFetchingMore(true);
    setLoadMoreError(false);

    const variables = {
      ...fetchMoreVariablesRef.current,
      [cursorVariableName]: endCursor,
    };

    let result;
    let failure: unknown;
    try {
      result = await fetchPage(client, observable, variables);
    } catch (error) {
      failure = error;
    }

    // The connection went while the page was out: the same wait as above, and
    // no page landed for the re-entry guard to hold back behind.
    const failed = !result && !offlineNow();
    if (!result && !failed) {
      pageOwed.current = true;
      isFetchingMoreRef.current = false;
    }
    if (failed) {
      errorService.reportError(failure, { operation: 'Pagination.loadMore' });
    }

    // A refused cursor cannot be retried — the same value is all this hook has,
    // and re-presenting it loops. Re-read from page one instead and show the
    // reader nothing: the list keeps working, and the refusal is in the log.
    if (
      failed &&
      restart &&
      refusalOf(failure, endCursor)?.kind === 'staleCursor'
    ) {
      try {
        result = await restart();
      } catch (restartError) {
        errorService.reportError(restartError, {
          operation: 'Pagination.restartAfterDeadCursor',
        });
      }
    }

    setIsFetchingMore(false);
    setPagesSettled(settled => settled + 1);
    if (failed && !result) {
      setLoadMoreError(true);
    }
  };

  const loadOwedPage = useEffectEvent(() => {
    pageOwed.current = false;
    void loadMore();
  });

  useEffect(() => {
    if (!offline && !loading && pageOwed.current) loadOwedPage();
  }, [offline, loading]);

  const isLoadingMore = isFetchingMore;

  return {
    hasMore,
    loadMore,
    isLoadingMore,
    loadMoreError,
  };
}
