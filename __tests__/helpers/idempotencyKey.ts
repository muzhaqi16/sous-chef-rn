import type { ApolloLink } from '@apollo/client';
import { isRecord } from '#utils/isRecord';

/** The API's bound on the field (its `operationIdSchema`). */
const KEY_FIELD = /^"([A-Za-z0-9_-]{1,64})"$/;

/** A write's `Idempotency-Key` field as sent, or undefined where it sent none. */
export const idempotencyKeyFieldOf = (
  operation: ApolloLink.Operation,
): string | undefined => {
  const { headers } = operation.getContext();
  const field: unknown = isRecord(headers)
    ? headers['idempotency-key']
    : undefined;
  return typeof field === 'string' ? field : undefined;
};

/** A write's key as the API reads it: the quoted field, within its bound. */
export const idempotencyKeyOf = (
  operation: ApolloLink.Operation,
): string | undefined =>
  KEY_FIELD.exec(idempotencyKeyFieldOf(operation) ?? '')?.[1];

/** Whether the API refuses the request for its key before running it. */
export const isRefusedKeyField = (field: string | undefined): boolean =>
  field !== undefined && !KEY_FIELD.test(field);
