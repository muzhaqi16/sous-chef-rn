import type { GraphQLFormattedError } from 'graphql';
import { describeValue } from '#utils/errorSerialization';
import { isRecord } from '#utils/isRecord';

const CARRIED = 'heldReadFailure';

/**
 * A thrown failure as one entry of an answer's `errors`, for a read answered
 * with the held copy: Apollo wraps the entries in an error of its own class.
 */
export const carryFailure = (failure: unknown): GraphQLFormattedError => ({
  message: failure instanceof Error ? failure.message : describeValue(failure),
  extensions: { [CARRIED]: failure },
});

/** What really failed: the failure an answer's error carries, else the error itself. */
export function failureOf(error: unknown): unknown {
  if (!isRecord(error) || !Array.isArray(error.errors)) return error;
  const entries: readonly unknown[] = error.errors;
  const [entry] = entries;
  const extensions = isRecord(entry) ? entry.extensions : undefined;
  return isRecord(extensions) && CARRIED in extensions
    ? extensions[CARRIED]
    : error;
}
