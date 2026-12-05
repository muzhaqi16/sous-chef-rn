import { ApolloLink } from '@apollo/client';
import { isMutationOperation } from '@apollo/client/utilities';
import { tap } from 'rxjs';
import { feedEngine } from '#apollo/feed/feedEngine';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { isRecord } from '#utils/isRecord';

/** Whether `value` holds an object of one of `typenames`, at any depth. */
const names = (value: unknown, typenames: ReadonlySet<string>): boolean => {
  if (Array.isArray(value)) return value.some(entry => names(entry, typenames));
  if (!isRecord(value)) return false;
  const { __typename: typename } = value;
  if (typeof typename === 'string' && typenames.has(typename)) return true;
  return Object.values(value).some(entry => names(entry, typenames));
};

/**
 * An online write of rows the replica holds lands nothing on the device: its
 * answer names them, and the feed brings them. The server's poke for it names
 * this device, whose own pokes are skipped, so the write catches the feed up.
 * A row write lands its answer through its mutator and asks for nothing.
 */
export const createOnlineWriteCatchUpLink = () => {
  const typenames = new Set(
    REPLICA_SCOPES.flatMap(({ tables }) =>
      tables.map(({ typename }) => typename),
    ),
  );
  return new ApolloLink((operation, forward) => {
    if (
      !isMutationOperation(operation.query) ||
      Object.hasOwn(ROW_MUTATORS, operation.operationName ?? '')
    ) {
      return forward(operation);
    }
    return forward(operation).pipe(
      tap(result => {
        if ('data' in result && names(result.data, typenames)) {
          feedEngine.catchUp();
        }
      }),
    );
  });
};
