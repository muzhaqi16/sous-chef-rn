import { useApolloClient, useMutation } from '@apollo/client/react';
import { CreateOutcome } from '#graphql/generated/schemaTypes';
import {
  settledStatus,
  type SettledFailure,
} from '#apollo/utils/settleMutation';
import type {
  AddedLine,
  LineRequest,
  NewLineShown,
} from '#entities/shoppingList/domain/lineAdd';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import type { AddItemToShoppingListMutation } from '#features/shoppingList/graphql/shoppingList.generated';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import {
  addItemsInSlices,
  createShoppingListRow,
} from '#features/shoppingList/offline/createShoppingListRow';
import { newLines } from '#features/shoppingList/offline/newLines';
import { isListedToBuy } from '#features/shoppingList/offline/readListRow';
import { addItemToShoppingListWrite } from '#features/shoppingList/offline/localWrites';

/** How each line of an applied answer ended. */
const addedLinesOf = (
  data: AddItemToShoppingListMutation | null | undefined,
): AddedLine[] =>
  (appliedPayload(data)?.results ?? []).map(line => ({
    index: line.index,
    rowId: line.success ? line.item?.id ?? null : null,
    merged: line.outcome === CreateOutcome.Merged,
  }));

/** How the add of one line ended. */
interface AddedRow {
  /**
   * The line it landed on: the server's when it folded the add into a line
   * the list had, else the id the add minted.
   */
  id: string;
  /** `kept` once the line is added or its add queued. */
  outcome: 'kept' | 'reverted';
  /** Why the line was taken back, for the surface to present; never presented here. */
  failure: SettledFailure | null;
  /** The server dropped the package size the line asked for. */
  packageSizeCleared: boolean;
}

/** One batch, as it ended: what was sent, and what the server said of it. */
export interface AddedBatch<TItem> {
  sent: readonly TItem[];
  /** How each line ended, by its place in `sent`; none when failed or queued. */
  lines: readonly AddedLine[];
  /** The batch was refused whole, so none of its rows landed. */
  failed: boolean;
  /** Whether the list showed this row before the answer landed. */
  wasListed: (rowId: string) => boolean;
}

/**
 * The one door to adding lines to a list, from any feature: one document, one
 * local write, one replay. `addRow` adds a line and settles it; `addRows` sends
 * many in batches the API accepts, each settled on its own, and tells
 * `onBatch` how each one ended.
 */
export function useAddShoppingRows() {
  const client = useApolloClient();
  const [mutate, { loading: adding }] = useMutation(
    addItemToShoppingListWrite.document,
    { context: { localFirst: true } },
  );

  const addRow = async (args: {
    listId: string;
    row: NewLineShown;
    line: LineRequest;
    fallback: string;
  }): Promise<AddedRow> => {
    const { data, ...created } = await createShoppingListRow(client.cache, {
      ...args,
      send: mutate,
      write: addItemToShoppingListWrite,
    });
    const [answered] = appliedPayload(data)?.results ?? [];
    return { ...created, packageSizeCleared: !!answered?.packageSizeCleared };
  };

  const addRows = <TItem extends LineRequest & { readonly id: string }>(
    listId: string,
    items: readonly TItem[],
    rowOf: (line: TItem) => (NewLineShown & { readonly id: string }) | null,
    fallback: string,
    onBatch?: (batch: AddedBatch<TItem>) => void,
  ): Promise<SettledFailure | null> =>
    addItemsInSlices(
      client.cache,
      listId,
      items,
      line => {
        const row = rowOf(line);
        return row && { ...row, shoppingListId: listId };
      },
      write => {
        const sent = write.variables.input.items;
        let lines: readonly AddedLine[] = [];
        let listed: ReadonlySet<string> = new Set();
        // Once, as the batch ended: the update runs for a refusal too.
        const report = (failed: boolean) =>
          onBatch?.({
            sent,
            lines: failed ? [] : lines,
            failed,
            wasListed: rowId => !failed && listed.has(rowId),
          });
        return mutate({
          ...write,
          // Read before the answer is committed: a merged line counts as
          // already listed only when the list showed it beforehand.
          update: (cache, result) => {
            lines = addedLinesOf(result.data);
            listed = new Set(
              lines.flatMap(({ rowId }) =>
                rowId && isListedToBuy(listId, rowId) ? [rowId] : [],
              ),
            );
            write.update(cache, result);
          },
        }).then(
          result => {
            report(settledStatus(result) === 'failed');
            return result;
          },
          (error: unknown) => {
            report(true);
            throw error;
          },
        );
      },
      {
        write: addItemToShoppingListWrite,
        fallback,
        linesReported: onBatch !== undefined,
      },
    );

  /** Adds `lines` to the list in the app's values; resolves to the first refusal, or null. */
  const addLines = (
    listId: string,
    lines: readonly NewListLine[],
    fallback: string,
  ) => {
    const sent = newLines(lines, listId);
    return addRows(listId, sent.items, sent.rowOf, fallback);
  };

  return {
    addRow,
    addRows,
    addLines,
    /** A batch is on its way to the server. */
    adding,
  };
}
