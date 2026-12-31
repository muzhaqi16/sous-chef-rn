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

/** Moves the writes queued behind the stack `queuedId` onto the one answered. */
const adoptRow = (
  adopt: Parameters<ReplayReconciler>[3],
  queuedId: unknown,
  row: unknown,
): void => {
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
    adoptRow(adopt, input[subjectKey], answeredStack(payload));
  };

/** The same for a batch of adds, whose results come in the order sent. */
export const adoptAnsweredStacks: ReplayReconciler = (
  _cache,
  variables,
  data,
  adopt,
) => {
  const input: unknown = variables.input;
  const payload: unknown = extractMutationPayload(data);
  if (!isRecord(input) || !Array.isArray(input.items)) return;
  if (!isRecord(payload) || !Array.isArray(payload.results)) return;
  const { results } = payload;
  input.items.forEach((item: unknown, at) => {
    const result: unknown = results[at];
    if (isRecord(result)) adoptRow(adopt, idOf(item), result.pantryItem);
  });
};
