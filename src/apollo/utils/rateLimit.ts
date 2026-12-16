import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import { refusalEnvelopeOf } from '#apollo/utils/graphqlErrors';

// The only two budgets the API refuses with; exact codes, never a `RATE_` prefix.
const RATE_LIMIT_CODES: string[] = [
  // The global budget, refused before execution: its code and `retryAfter`
  // arrive in the body of a 429, read through `refusalEnvelopeOf`.
  TopLevelErrorCode.RateLimitExceeded,
  // A single operation's own budget (createItemEditSuggestion: 10/hour), which
  // fires while well under the global one.
  TopLevelErrorCode.OperationRateLimited,
];

export interface RateLimitDetails {
  retryAfter: number | null;
}

interface GraphQLErrorLike {
  extensions?: { code?: string; retryAfter?: number };
  message?: string;
}

interface ApolloErrorLike {
  graphQLErrors?: GraphQLErrorLike[];
  // Apollo Client 4 surfaces top-level GraphQL errors as `CombinedGraphQLErrors.errors`.
  errors?: GraphQLErrorLike[];
  extensions?: { code?: string; retryAfter?: number };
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
  return refusalNamed(error, RATE_LIMIT_CODES);
}

/** A refusal coded one of `codes`, with the wait it names, if any. */
function refusalNamed(
  error: unknown,
  codes: readonly string[],
): RateLimitDetails | null {
  const envelope = refusalEnvelopeOf(error);
  if (envelope) {
    return codes.includes(envelope.code)
      ? { retryAfter: envelope.retryAfter }
      : null;
  }
  const err = toErrorObject(error);
  if (!err) return null;

  let rateLimitError: GraphQLErrorLike | undefined;

  const graphQLErrors = graphQLErrorsOf(err);
  if (graphQLErrors) {
    rateLimitError = graphQLErrors.find(gqlErr =>
      codes.includes(gqlErr.extensions?.code ?? ''),
    );
  } else if (codes.includes(err.extensions?.code ?? '')) {
    rateLimitError = err;
  }

  if (!rateLimitError) return null;

  return {
    retryAfter:
      typeof rateLimitError.extensions?.retryAfter === 'number'
        ? rateLimitError.extensions.retryAfter
        : null,
  };
}

/** The wait when a rate-limit refusal states none. */
const RATE_LIMIT_FALLBACK_MS = 60_000;

/** How long a rate-limit refusal asks the caller to wait; null for any other error. */
function rateLimitWaitMs(error: unknown): number | null {
  const details = getRateLimitDetails(error);
  if (!details) return null;
  const { retryAfter } = details;
  return retryAfter && retryAfter > 0
    ? retryAfter * 1000
    : RATE_LIMIT_FALLBACK_MS;
}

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

/** How long the server asks before anything is sent again; null for any other error. */
export function serverWaitMs(error: unknown): number | null {
  return rateLimitWaitMs(error) ?? shedWaitMs(error);
}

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
