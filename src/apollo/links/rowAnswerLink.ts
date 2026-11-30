import { ApolloLink } from '@apollo/client';
import { isQueryOperation } from '@apollo/client/utilities';
import { tap } from 'rxjs';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { isRecord } from '#utils/isRecord';

/** Set on a read whose caller lands its rows itself, as the change feed does. */
export const LANDS_ITS_ROWS = 'landsItsRows';

/**
 * A read's answer refreshes the rows the row store holds, as Apollo stores it
 * in its cache. Nearer the network than `answerOrderingLink`, which lays the
 * cache's copy over an answer; the store guards versions itself. An answer
 * with a failed field refreshes nothing, so the store keeps what it holds.
 */
export const createRowAnswerLink = () =>
  new ApolloLink((operation, forward) => {
    if (
      !isQueryOperation(operation.query) ||
      operation.getContext()[LANDS_ITS_ROWS] === true
    ) {
      return forward(operation);
    }
    return forward(operation).pipe(
      tap(result => {
        if (result.errors?.length) return;
        if ('data' in result && isRecord(result.data)) {
          pendingWritesOf(operation.client.cache).refreshRows(result.data);
        }
      }),
    );
  });
