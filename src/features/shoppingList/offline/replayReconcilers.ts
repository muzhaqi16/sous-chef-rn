/**
 * A shopping-list replay the server answered with a row other than the one
 * minted: the writes queued behind it move onto that row. Also what a replayed
 * completion could not move. The rows settle the rest.
 */
import { extractMutationPayload } from '#apollo/utils/mutationPayload';
import type { ReplayReconcilerTable } from '#apollo/offlineQueue/types';
import { SHOPPING_LIST_TABLE } from '#entities/shoppingList/listRows.generated';
import { movedLineId } from '#features/shoppingList/utils/movedLineId';
import type { CompleteShoppingListMutation } from '#features/shoppingList/graphql/shoppingList.generated';
import { translateIn } from '#i18n';
import { heldRow } from '#replica/useRow';
import { toastService } from '#services/toastService';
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

export type CompletionPayload = Extract<
  CompleteShoppingListMutation['completeShoppingList'],
  { __typename: 'CompleteShoppingListPayload' }
>;

const MOVED_LINES = 'movedLines' satisfies keyof CompletionPayload;

/** What became of an unbought line a completion was to move. */
interface MovedLine {
  /** Its id on the completed list. */
  lineId: string;
  /** The line it is on the other list; null where it stayed. */
  landed: { id: string; version?: number } | null;
}

/** A completion's answer for each line it moved, or could not. */
export function movedLinesOf(data: unknown): MovedLine[] {
  const payload: unknown = extractMutationPayload(data);
  const results = isRecord(payload) ? payload[MOVED_LINES] : undefined;
  return Array.isArray(results)
    ? results.flatMap((result: unknown) =>
        isRecord(result) && typeof result.shoppingListItemId === 'string'
          ? [
              {
                lineId: result.shoppingListItemId,
                landed:
                  result.didSucceed === true
                    ? serverRow(result.shoppingListItem)
                    : null,
              },
            ]
          : [],
      )
    : [];
}

/** A moved line the other list already had one for returns as that line. */
export const reconcileMovedLinesReplay: Reconciler = (
  _cache,
  { input },
  data,
  adopt,
) => {
  const targetId = isRecord(input) && input.moveUnboughtToShoppingListId;
  if (typeof targetId !== 'string') return;
  for (const { lineId, landed } of movedLinesOf(data)) {
    const mintedId = movedLineId(targetId, lineId);
    if (!landed || landed.id === mintedId) continue;
    adopt?.({ mintedId, survivingId: landed.id, version: landed.version });
  }
};

const t = translateIn('shoppingList');

/** Says which list kept items, as its queued completion is answered without them. */
export const tellUnmovedLines: Reconciler = (_cache, { input }, data) => {
  const count = movedLinesOf(data).filter(({ landed }) => !landed).length;
  const list =
    isRecord(input) && typeof input.id === 'string'
      ? heldRow(SHOPPING_LIST_TABLE, input.id)
      : null;
  if (count === 0 || !list) return;
  toastService.info(t('unboughtItems.stayed', { count, name: list.name }));
};
