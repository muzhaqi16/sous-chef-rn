/**
 * A shopping-list replay the server answered with a row other than the one
 * minted: the writes queued behind it move onto that row. The rows settle the rest.
 */
import { extractMutationPayload } from '#apollo/utils/mutationPayload';
import type { ReplayReconcilerTable } from '#apollo/offlineQueue/types';
import { isRecord } from '#utils/isRecord';

type Reconciler = ReplayReconcilerTable[string];

const serverRow = (value: unknown): { id: string; version?: number } | null =>
  isRecord(value) && typeof value.id === 'string'
    ? {
        ...value,
        id: value.id,
        version: typeof value.version === 'number' ? value.version : undefined,
      }
    : null;

/** Lines pair with their answers by the echoed `index`, else by position. */
function adoptMergedLines(
  adopt: Parameters<Reconciler>[3],
  items: unknown[],
  results: unknown[],
): void {
  results.forEach((result: unknown, position) => {
    if (!isRecord(result)) return;
    const index = typeof result.index === 'number' ? result.index : position;
    const line: unknown = items[index];
    const item = serverRow(result.item);
    if (!isRecord(line) || typeof line.id !== 'string' || !item) return;
    if (result.didSucceed === false || item.id === line.id) return;
    adopt?.({ mintedId: line.id, survivingId: item.id, version: item.version });
  });
}

export const reconcileShoppingAddReplay: Reconciler = (
  _cache,
  variables,
  data,
  adopt,
) => {
  const input: unknown = variables.input;
  if (!isRecord(input) || !Array.isArray(input.items)) return;
  const payload: unknown = extractMutationPayload(data);
  if (!isRecord(payload) || !Array.isArray(payload.results)) return;
  adoptMergedLines(adopt, input.items, payload.results);
};

/** A list created with lines answers them as a batch add does. */
export const reconcileShoppingCreateReplay: Reconciler = (
  _cache,
  variables,
  data,
  adopt,
) => {
  const input: unknown = variables.input;
  if (!isRecord(input) || !Array.isArray(input.items)) return;
  const payload: unknown = extractMutationPayload(data);
  if (!isRecord(payload) || !Array.isArray(payload.itemResults)) return;
  adoptMergedLines(adopt, input.items, payload.itemResults);
};

/** The stack each line sent was minted, by the line. */
const mintedStacks = (lines: unknown[]): Map<string, string> =>
  new Map(
    lines.flatMap((line: unknown): [string, string][] =>
      isRecord(line) &&
      typeof line.shoppingListItemId === 'string' &&
      typeof line.pantryItemId === 'string'
        ? [[line.shoppingListItemId, line.pantryItemId]]
        : [],
    ),
  );

/**
 * A batch move whose line restocked a stack the pantry held: its minted id
 * names the batch it added, and the stack is the one the pantry held.
 */
export const reconcileBatchMoveReplay: Reconciler = (
  _cache,
  variables,
  data,
  adopt,
) => {
  const input: unknown = variables.input;
  if (!isRecord(input) || !Array.isArray(input.lines)) return;
  const payload: unknown = extractMutationPayload(data);
  if (!isRecord(payload) || !Array.isArray(payload.results)) return;
  const minted = mintedStacks(input.lines);
  payload.results.forEach((result: unknown) => {
    if (!isRecord(result) || typeof result.shoppingListItemId !== 'string') {
      return;
    }
    const mintedId = minted.get(result.shoppingListItemId);
    const stack = serverRow(result.pantryItem);
    if (!mintedId || !stack || stack.id === mintedId) return;
    adopt?.({ mintedId, survivingId: stack.id, version: stack.version });
  });
};
