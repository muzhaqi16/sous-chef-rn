import { ApolloLink } from '@apollo/client';
import { isQueryOperation } from '@apollo/client/utilities';
import { catchError, map, of, throwError } from 'rxjs';
import { carryFailure } from '#utils/errors/carriedFailure';
import { isAbortError } from '#utils/isAbortError';
import { isRecord } from '#utils/isRecord';

type ErrorPath = readonly (string | number)[];

/** A list row's id, on the row or on the node of a connection's edge. */
function rowId(row: unknown): unknown {
  if (!isRecord(row)) return undefined;
  return isRecord(row.node) ? row.node.id : row.id;
}

/** The list row the answer put at `index`, as the device holds it. */
function heldRow(
  answer: readonly unknown[],
  held: readonly unknown[],
  index: number,
): unknown {
  const id = rowId(answer[index]);
  return id === undefined
    ? undefined
    : held.find(heldOne => rowId(heldOne) === id);
}

/**
 * The answer with the held value back at `path`. A failure nulls its field or,
 * for a non-null one, the nearest nullable parent, so the first null on the way
 * down is what it took.
 */
function restored(answer: unknown, held: unknown, path: ErrorPath): unknown {
  const [step, ...rest] = path;
  if (step === undefined || answer === null) return held;
  if (typeof step === 'number') {
    if (!Array.isArray(answer) || !Array.isArray(held)) return answer;
    const rows: readonly unknown[] = answer;
    const row = heldRow(rows, held, step);
    return row === undefined
      ? rows
      : rows.map((one, index) =>
          index === step ? restored(one, row, rest) : one,
        );
  }
  return isRecord(answer) && isRecord(held) && step in held
    ? { ...answer, [step]: restored(answer[step], held[step], rest) }
    : answer;
}

/**
 * A read that fails keeps what the device holds, and its errors still reach the
 * caller. A failed field's held value goes back at its error's path. A read with
 * no data at all, or no answer, is answered with the whole held copy: under
 * `errorPolicy: 'all'` Apollo drops the shown data otherwise (probe
 * `failedRefreshDropsData.library.test.ts`). With no complete copy held, the
 * failure lands as it came, and so does a page's, whose rows are never held.
 */
export const createHeldFieldLink = () =>
  new ApolloLink((operation, forward) => {
    if (!isQueryOperation(operation.query)) return forward(operation);
    const readHeld = (): unknown =>
      operation.client.cache.readQuery({
        query: operation.query,
        variables: operation.variables,
      });
    const heldAnswer = () =>
      operation.getContext().page === true ? null : readHeld();

    return forward(operation).pipe(
      map(result => {
        if (!('errors' in result) || !result.errors?.length) return result;
        // An answer refused before it ran states no `data` at all.
        const answered = 'data' in result ? result.data : null;
        if (!answered) {
          const data = heldAnswer();
          return isRecord(data) ? { ...result, data } : result;
        }
        const held = readHeld();
        if (!isRecord(held)) return result;
        const data = result.errors.reduce<unknown>(
          (answer, { path }) => (path ? restored(answer, held, path) : answer),
          answered,
        );
        return isRecord(data) ? { ...result, data } : result;
      }),
      catchError((failure: unknown) => {
        // A cancelled read has nobody left to show anything to.
        const data = isAbortError(failure) ? null : heldAnswer();
        return isRecord(data)
          ? of({ data, errors: [carryFailure(failure)] })
          : throwError(() => failure);
      }),
    );
  });
