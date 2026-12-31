import { useEffect, useState } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { errorService } from '#services/errorService';
import { fetchPage, type PagedQuery } from '#hooks/utils/fetchPage';
import { isApiUnavailable } from '#store/networkAccessors';

/** Where a connection's read stands, as its field policy keeps it. */
interface PageInfo {
  hasNextPage: boolean;
  endCursor?: string | null | undefined;
}

/**
 * Reads each page a connection has past its first, for a list needed whole;
 * `usePagination` reads one as it is scrolled. The query takes `$after`, and
 * the field's policy moves the cursor on. A failed page waits for the next read
 * of the first.
 */
export function useRemainingPages(
  { observable, loading }: { observable: PagedQuery; loading: boolean },
  pageInfo: PageInfo | undefined,
): { reading: boolean; error: unknown } {
  const client = useApolloClient();
  const [failure, setFailure] = useState<{
    cursor: string;
    error: unknown;
  } | null>(null);
  const after = pageInfo?.hasNextPage ? pageInfo.endCursor ?? null : null;

  // `loading` runs this again after each read of the first page, as a page
  // asked before a change is owed again.
  useEffect(() => {
    if (loading || !after) return;
    fetchPage(client, observable, { after }).then(
      () => setFailure(null),
      (error: unknown) => {
        setFailure({ cursor: after, error });
        if (isApiUnavailable()) return;
        errorService.reportError(error, {
          operation: `${operationNameOf(observable.query)}.page`,
        });
      },
    );
  }, [client, observable, loading, after]);

  const failed = failure !== null && failure.cursor === after;
  return {
    reading: after !== null && !failed,
    error: failed ? failure.error : undefined,
  };
}
