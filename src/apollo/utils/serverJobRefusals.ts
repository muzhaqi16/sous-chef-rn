import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { isAuthRefusalCode } from '#apollo/utils/authErrorCodes';
import { getRateLimitDetails } from '#apollo/utils/rateLimit';

/*
 * How a refused ask for server work queued under a client-minted id (a receipt
 * parse, a recipe capture) is read: an answer that stands, a daily allowance to
 * wait out, an update the API wants, or nothing that stops a resend.
 */

const PASSING_CODES: readonly string[] = [
  TopLevelErrorCode.InternalServerError,
  TopLevelErrorCode.ServiceUnavailable,
  // The operation's own budget, a minute long: traffic, as a 429 is.
  TopLevelErrorCode.OperationRateLimited,
];

// A traffic limit on the connection says nothing about the work asked for. A request
// that timed out answers 503, which passes as every server fault does.
const PASSING_STATUSES: readonly number[] = [401, 429];

/**
 * Whether a failed ask is the API's answer on the work asked for, which stands. One
 * that never arrived, a server fault, a traffic limit and a session mid-refresh
 * are not: the same ask may well succeed when sent again.
 */
export function isVerdict(error: unknown): boolean {
  if (ServerError.is(error)) {
    return (
      error.statusCode < 500 && !PASSING_STATUSES.includes(error.statusCode)
    );
  }
  if (!CombinedGraphQLErrors.is(error)) return false;
  if (getRateLimitDetails(error)?.budget === 'client') return false;
  return error.errors.every(({ extensions }) => {
    const code = extensions?.code;
    return (
      typeof code === 'string' &&
      !PASSING_CODES.includes(code) &&
      !isAuthRefusalCode(code)
    );
  });
}

/** Seconds until the daily allowance is back, when that is what refused the ask. */
export const dailyAllowanceWait = (error: unknown): number | null => {
  const limit = getRateLimitDetails(error);
  if (limit?.budget !== 'allowance') return null;
  return limit.retryAfter && limit.retryAfter > 0 ? limit.retryAfter : null;
};

/** The API wants this build updated before it answers. */
export const isUpgradeRequired = (error: unknown): boolean =>
  CombinedGraphQLErrors.is(error) &&
  error.errors.some(
    ({ extensions }) =>
      extensions?.code === TopLevelErrorCode.ClientUpgradeRequired,
  );
