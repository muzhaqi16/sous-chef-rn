import type { ReplayReconciler } from '#apollo/offlineQueue/types';
import { extractMutationPayload } from '#apollo/utils/mutationPayload';
import { isRecord } from '#utils/isRecord';

/** The stack a write landed on: the payload's own, else its ledger row's. */
const answeredStack = (payload: Record<string, unknown>): unknown =>
  isRecord(payload.pantryItem)
    ? payload.pantryItem
    : isRecord(payload.pantryItemUsage)
    ? payload.pantryItemUsage.pantryItem
    : undefined;

const idOf = (value: unknown): string | undefined =>
  isRecord(value) && typeof value.id === 'string' ? value.id : undefined;

/** The id of the stack a write's answer says it landed on. */
export const answeredStackId = (data: unknown): string | undefined => {
  const payload: unknown = extractMutationPayload(data);
  return isRecord(payload) ? idOf(answeredStack(payload)) : undefined;
};

/**
 * A replay the server answered with a stack other than the one it named: the
 * writes queued behind it move onto that stack. `subjectKey` is the input
 * field naming the stack the write expected.
 */
export const adoptAnsweredStack =
  (subjectKey: 'id' | 'pantryItemId'): ReplayReconciler =>
  (_cache, variables, data, adopt) => {
    const input: unknown = variables.input;
    const payload: unknown = extractMutationPayload(data);
    if (!isRecord(input) || !isRecord(payload)) return;
    const queuedId = input[subjectKey];
    const row = answeredStack(payload);
    const servedId = idOf(row);
    if (typeof queuedId !== 'string' || !servedId || servedId === queuedId) {
      return;
    }
    adopt?.({
      mintedId: queuedId,
      survivingId: servedId,
      version:
        isRecord(row) && typeof row.version === 'number'
          ? row.version
          : undefined,
    });
  };
