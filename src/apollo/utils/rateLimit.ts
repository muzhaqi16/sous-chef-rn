import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import { refusalEnvelopeOf } from '#apollo/utils/graphqlErrors';

// The only two codes the API refuses a budget with; never a `RATE_` prefix.
const RATE_LIMIT_CODES: string[] = [
  TopLevelErrorCode.RateLimitExceeded,
  TopLevelErrorCode.OperationRateLimited,
];

/**
 * Whose budget is spent: every request this client sends (`client`), one
 * operation's traffic (`operation`), or the allowance of the work one operation
 * asks for (`allowance`), which has the client's code and names no `limiter`.
 */
export type RateLimitBudget = 'client' | 'operation' | 'allowance';

export interface RateLimitDetails {
  retryAfter: number | null;
  budget: RateLimitBudget;
}

interface RefusalWait {
  code: string;
  retryAfter: number | null;
  /** It names a limiter, or never reached execution. */
  atTheGate: boolean;
}

interface GraphQLErrorLike {
  extensions?: { code?: string; retryAfter?: number; limiter?: string };
  message?: string;
}

interface ApolloErrorLike {
  graphQLErrors?: GraphQLErrorLike[];
  // Apollo Client 4 surfaces top-level GraphQL errors as `CombinedGraphQLErrors.errors`.
  errors?: GraphQLErrorLike[];
  extensions?: GraphQLErrorLike['extensions'];
  message?: string;
}

function graphQLErrorsOf(err: ApolloErrorLike): GraphQLErrorLike[] | undefined {
  return err.graphQLErrors ?? err.errors;
}

function toErrorObject(error: unknown): ApolloErrorLike | null {
  if (error == null || typeof error !== 'object') return null;
  return error;
}

export function isRateLimitError(error: unknown): boolean {
  return getRateLimitDetails(error) !== null;
}

export function getRateLimitDetails(error: unknown): RateLimitDetails | null {
  const refusal = refusalNamed(error, RATE_LIMIT_CODES);
  return (
    refusal && { retryAfter: refusal.retryAfter, budget: budgetOf(refusal) }
  );
}

function budgetOf({ code, atTheGate }: RefusalWait): RateLimitBudget {
  if (code === TopLevelErrorCode.OperationRateLimited) return 'operation';
  return atTheGate ? 'client' : 'allowance';
}

/** A refusal coded one of `codes`, with the wait it names, if any. */
function refusalNamed(
  error: unknown,
  codes: readonly string[],
): RefusalWait | null {
  const envelope = refusalEnvelopeOf(error);
  if (envelope) {
    return codes.includes(envelope.code)
      ? {
          code: envelope.code,
          retryAfter: envelope.retryAfter,
          atTheGate: true,
        }
      : null;
  }
  const err = toErrorObject(error);
  if (!err) return null;

  const refusal = (graphQLErrorsOf(err) ?? [err]).find(({ extensions }) =>
    codes.includes(extensions?.code ?? ''),
  )?.extensions;
  if (refusal?.code === undefined) return null;

  return {
    code: refusal.code,
    retryAfter:
      typeof refusal.retryAfter === 'number' ? refusal.retryAfter : null,
    atTheGate: refusal.limiter !== undefined,
  };
}

/** The wait when a rate-limit refusal states none. */
const RATE_LIMIT_FALLBACK_MS = 60_000;

/**
 * The wait a load shed names: the API answering `SERVICE_UNAVAILABLE` with a
 * `retryAfter` (body or `Retry-After` header). One naming no wait, such as a
 * pool timeout, is a fault, not a shed.
 */
function shedWaitMs(error: unknown): number | null {
  const retryAfter = refusalNamed(error, [
    TopLevelErrorCode.ServiceUnavailable,
  ])?.retryAfter;
  return retryAfter && retryAfter > 0 ? retryAfter * 1000 : null;
}

export interface ServerWait {
  ms: number;
  /** Only the refused operation waits; every other one still runs. */
  oneOperation: boolean;
}

/** The wait a rate limit or a shed asks for; null for any other error. */
export function serverWait(error: unknown): ServerWait | null {
  const limit = getRateLimitDetails(error);
  if (limit) {
    const { retryAfter, budget } = limit;
    return {
      ms:
        retryAfter && retryAfter > 0
          ? retryAfter * 1000
          : RATE_LIMIT_FALLBACK_MS,
      oneOperation: budget !== 'client',
    };
  }
  const shedMs = shedWaitMs(error);
  return shedMs === null ? null : { ms: shedMs, oneOperation: false };
}

/** How long the server asks before a resend; null for any other error. */
export const serverWaitMs = (error: unknown): number | null =>
  serverWait(error)?.ms ?? null;

/** A 503 the API answered itself, naming a wait: it is there, only busy. */
export const isShed = (error: unknown): boolean => shedWaitMs(error) !== null;

/**
 * `ms` and up to a fifth more, so devices told the same wait spread out. The
 * server's wait is a floor, never cut short.
 */
export const withJitter = (ms: number): number =>
  ms + Math.round(Math.random() * ms * 0.2);

export function getRateLimitMessage(error: unknown): string {
  const retryAfter = getRateLimitDetails(error)?.retryAfter;
  if (!retryAfter || retryAfter <= 0) return t('errors.rateLimitGeneric');
  if (retryAfter >= 60) {
    return t('errors.rateLimitMinutes', { count: Math.ceil(retryAfter / 60) });
  }
  return t('errors.rateLimitSeconds', { count: retryAfter });
}
