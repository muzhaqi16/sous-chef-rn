import type { ApolloLink } from '@apollo/client';
import { isRecord } from '#utils/isRecord';

/** A write's key as the API reads it: the quoted `Idempotency-Key` field. */
export const idempotencyKeyOf = (
  operation: ApolloLink.Operation,
): string | undefined => {
  const { headers } = operation.getContext();
  const field: unknown = isRecord(headers)
    ? headers['idempotency-key']
    : undefined;
  const quoted = typeof field === 'string' ? /^"(.+)"$/.exec(field) : null;
  return quoted?.[1];
};
