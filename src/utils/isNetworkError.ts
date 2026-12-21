import { failureOf } from './errors/carriedFailure';
import { socketCloseOf } from './errors/libraryErrorMessages';
import { TimeoutError } from './errors/timeoutError';
import { NetworkRequestError } from './errors/networkRequestError';

/**
 * A request that never got an answer: the HTTP link's fetch rethrows a failed
 * request as `NetworkRequestError`, our own deadlines throw `TimeoutError`, and
 * `GraphQLWsLink` reports a socket close. An `AbortError` is a cancellation.
 * A read answered with the held copy is judged by the failure it carries.
 */
export function isNetworkError(error: unknown): boolean {
  const failure = failureOf(error);
  if (
    failure instanceof NetworkRequestError ||
    failure instanceof TimeoutError
  ) {
    return true;
  }
  return failure instanceof Error && socketCloseOf(failure) !== null;
}
