import {
  ErrorDisposition,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { errorService } from '#services/errorService';
import { serializeError } from '#utils/errorSerialization';
import { getTopLevelGraphQLError } from '#apollo/utils/graphqlErrors';
import {
  isArmorRejection,
  isNonIterableSubscriptionResolver,
  socketCloseOf,
} from '#utils/errors/libraryErrorMessages';
import { isNetworkError } from '#utils/isNetworkError';
import { isRetryableWebSocketClose } from '#apollo/links/wsCloseCodes';

interface SubscriptionError {
  message?: string;
}

/**
 * Did the transport end this subscription, and can re-subscribing work? The
 * verdict comes from {@link isRetryableWebSocketClose}, the table the socket
 * itself reads, so a code that latched reconnection off is never restarted.
 */
export const classifyTransportTermination = (
  error: SubscriptionError,
): { code?: number } | null => {
  const close = socketCloseOf(error);
  // No code: a connection-level failure (DNS, TCP, an error event). Transient.
  if (!close || close.code === undefined) return close;

  return isRetryableWebSocketClose({ code: close.code, reason: '' })
    ? close
    : null;
};

/**
 * A server end a later attempt can get past, as the API says of each refusal: a
 * full subscription budget, a fault while it restarts. Any other repeats as it is.
 */
export const isRetryableServerEnd = (error: unknown): boolean =>
  getTopLevelGraphQLError(error)?.disposition === ErrorDisposition.Retry;

/**
 * Narrow, since a permanent rejection disables a stream for the session. An
 * update clears a refused document, never a resend of the same one.
 */
const PERMANENT_REJECTION_CODES = new Set<string>([
  'BAD_USER_INPUT',
  'GRAPHQL_VALIDATION_FAILED',
  'GRAPHQL_PARSE_FAILED',
  TopLevelErrorCode.ValidationFailed,
  TopLevelErrorCode.BadRequest,
]);

/**
 * The server refused the DOCUMENT (too deep or too costly) and will every
 * time, so never retry. An armor rejection's code varies, so it is recognised
 * on its own.
 */
export const isPermanentSubscriptionRejection = (
  error: SubscriptionError,
): boolean => {
  if (isArmorRejection(error)) return true;

  const top = getTopLevelGraphQLError(error);
  if (!top) return false;
  return isArmorRejection(top) || PERMANENT_REJECTION_CODES.has(top.code);
};

/**
 * Reports a subscription failure neither transport churn, which recovers on its
 * own, nor a resolver that returned no stream explains. Re-subscribing is
 * `useSubscriptionTransportRecovery`'s.
 */
export const reportSubscriptionError = (
  operationName: string,
  error: SubscriptionError,
): void => {
  if (isNetworkError(error) || isNonIterableSubscriptionResolver(error)) {
    return;
  }
  errorService.reportError(
    new Error(`Subscription ${operationName} failed with non-resolver error`),
    {
      operation: 'subscriptionError',
      subscription: operationName,
      error: serializeError(error),
    },
  );
};
