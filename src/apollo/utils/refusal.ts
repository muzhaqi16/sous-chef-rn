import { ServerError } from '@apollo/client/errors';
import { ErrorCode, TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import type { Refusal, RefusalKind } from '#domain/refusal';
import {
  dailyAllowanceWait,
  isUpgradeRequired,
  isVerdict,
} from '#apollo/utils/serverJobRefusals';
import {
  getTopLevelGraphQLError,
  isDeadCursorError,
  refusalEnvelopeOf,
  RESOURCE_ACCESS_LOST_CODES,
} from '#apollo/utils/graphqlErrors';
import { getRateLimitDetails } from '#apollo/utils/rateLimit';
import { isVersionConflictCode } from '#apollo/utils/versionConflict';

// Widened to `string`: a code is read off an untyped channel.
const GONE: string = ErrorCode.NotFound;
const INVALID_CODES: readonly string[] = [
  ErrorCode.ValidationFailed,
  ErrorCode.UnitInvalid,
  TopLevelErrorCode.BadRequest,
];
const FAULT_CODES: readonly string[] = [
  ErrorCode.InternalServerError,
  ErrorCode.Deadlock,
  TopLevelErrorCode.ServiceUnavailable,
];

/** A dotted path's last named segment: `input.media.imageUrl` is `imageUrl`. */
const lastNamedSegment = (path: string | null | undefined): string | null =>
  path
    ?.split('.')
    .filter(segment => !/^\d+$/.test(segment))
    .pop() ?? null;

const nonEmpty = (value: string | undefined): string | null =>
  value === undefined || value === '' ? null : value;

function kindOfCode(code: string | null): RefusalKind {
  if (code === null) return 'other';
  if (isVersionConflictCode(code)) return 'versionConflict';
  if (code === GONE) return 'notFound';
  if (RESOURCE_ACCESS_LOST_CODES.has(code)) return 'accessLost';
  if (INVALID_CODES.includes(code)) return 'invalid';
  if (FAULT_CODES.includes(code)) return 'busy';
  return 'other';
}

/**
 * What the server refused, in the app's terms; null for a failure that carries
 * no answer from it (the network, a request never sent). `cursor` is the page
 * cursor a read sent, so a refusal of it reads as `staleCursor`.
 */
export function refusalOf(error: unknown, cursor?: unknown): Refusal | null {
  const top = getTopLevelGraphQLError(error);
  const envelope = top ? null : refusalEnvelopeOf(error);
  if (!top && !envelope && !ServerError.is(error)) return null;

  const code = nonEmpty(top?.code ?? envelope?.code);
  const allowanceWait = dailyAllowanceWait(error);
  const rateLimit = getRateLimitDetails(error);
  const faultStatus =
    ServerError.is(error) &&
    (error.statusCode >= 500 || error.statusCode === 429);

  let kind: RefusalKind;
  if (isDeadCursorError(error, cursor)) kind = 'staleCursor';
  else if (isUpgradeRequired(error)) kind = 'upgradeRequired';
  else if (allowanceWait !== null) kind = 'allowanceSpent';
  else if (rateLimit || faultStatus) kind = 'busy';
  else kind = kindOfCode(code);

  return {
    kind,
    code,
    field: lastNamedSegment(top?.field),
    retryAfter:
      allowanceWait ?? rateLimit?.retryAfter ?? envelope?.retryAfter ?? null,
    standing: isVerdict(error),
  };
}

/** A refusal member's verdict: it stands, and its code names its kind. */
export const refusalOfMember = (
  code: string | null,
  field: string | null,
): Refusal => ({
  kind: kindOfCode(code),
  code,
  field,
  retryAfter: null,
  standing: true,
});
