import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import { refusalEnvelopeOf } from '#apollo/utils/graphqlErrors';

// The only two budgets the API refuses with; exact codes, never a `RATE_` prefix.
const RATE_LIMIT_CODES: string[] = [
  // The global budget, refused before execution: its code and `retryAfter`
  // arrive in the body of a 429, read through `refusalEnvelopeOf`.
  TopLevelErrorCode.RateLimitExceeded,
  // A single operation's own budget (createItemSuggestion: 10/hour), which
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
  const envelope = refusalEnvelopeOf(error);
  if (envelope) {
    return RATE_LIMIT_CODES.includes(envelope.code)
      ? { retryAfter: envelope.retryAfter }
      : null;
  }
  const err = toErrorObject(error);
  if (!err) return null;

  let rateLimitError: GraphQLErrorLike | undefined;

  const graphQLErrors = graphQLErrorsOf(err);
  if (graphQLErrors) {
    rateLimitError = graphQLErrors.find(gqlErr =>
      RATE_LIMIT_CODES.includes(gqlErr.extensions?.code ?? ''),
    );
  } else if (RATE_LIMIT_CODES.includes(err.extensions?.code ?? '')) {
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
export function rateLimitWaitMs(error: unknown): number | null {
  const details = getRateLimitDetails(error);
  if (!details) return null;
  const { retryAfter } = details;
  return retryAfter && retryAfter > 0
    ? retryAfter * 1000
    : RATE_LIMIT_FALLBACK_MS;
}

export function getRateLimitMessage(error: unknown): string {
  const retryAfter = getRateLimitDetails(error)?.retryAfter;
  if (!retryAfter || retryAfter <= 0) return t('errors.rateLimitGeneric');
  if (retryAfter >= 60) {
    return t('errors.rateLimitMinutes', { count: Math.ceil(retryAfter / 60) });
  }
  return t('errors.rateLimitSeconds', { count: retryAfter });
}
