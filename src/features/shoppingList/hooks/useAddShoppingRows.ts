import { useApolloClient, useMutation } from '@apollo/client/react';
import { CreateOutcome } from '#graphql/generated/schemaTypes';
import {
  settledStatus,
  type SettledFailure,
} from '#apollo/utils/settleMutation';
import type {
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
import {
  isListedToBuy,
  readListRow,
} from '#features/shoppingList/offline/readListRow';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { addItemToShoppingListWrite } from '#features/shoppingList/offline/localWrites';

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
  wasPackageSizeCleared: boolean;
}

type SentLines = readonly { readonly id: string }[];

/** One batch, as it ended; every other line was added, or its add queued. */
export interface AddedBatch {
  /** The ids sent of the lines that did not land, alone or with the batch. */
  refused: readonly string[];
  /** The lines that added to one the list showed left to buy. */
  updated: number;
}

/**
 * The batch as its answer states it, read before the answer is committed; null
 * with no answer. A MERGED line is an update only when the list already showed
 * it: the server also answers MERGED for a bought or removed line it reuses,
 * which reappears.
 */
const answeredBatch = (
  listId: string,
  sent: SentLines,
  data: AddItemToShoppingListMutation | null | undefined,
): AddedBatch | null => {
  const results = appliedPayload(data)?.results;
  if (!results) return null;
  return {
    refused: results.flatMap(({ index, didSucceed, item }) => {
      const line = sent[index];
      return line && !(didSucceed && item) ? [line.id] : [];
    }),
    updated: results.filter(
      ({ didSucceed, item, outcome }) =>
        didSucceed &&
        item &&
        outcome === CreateOutcome.Merged &&
        isListedToBuy(listId, item.id),
    ).length,
  };
};

const countToBuy = (listId: string) => readListRow(listId)?.remainingItems ?? 0;

/**
 * The one door to adding lines to a list, from any feature: one document, one
 * local write, one replay. `addRow` adds a line and settles it; `addRows` sends
 * many in batches the API accepts, each settled on its own, and tells
 * `onBatch` how each one ended.
 */
export function useAddShoppingRows() {
  const client = useApolloClient();
  const withoutAccount = useUsesWithoutAccount();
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
    return {
      ...created,
      wasPackageSizeCleared: !!answered?.wasPackageSizeCleared,
    };
  };

  const addRows = <TItem extends LineRequest & { readonly id: string }>(
    listId: string,
    items: readonly TItem[],
    rowOf: (line: TItem) => (NewLineShown & { readonly id: string }) | null,
    fallback: string,
    onBatch?: (batch: AddedBatch) => void,
  ): Promise<SettledFailure | null> => {
    let toBuy = countToBuy(listId);
    return addItemsInSlices(
      client.cache,
      listId,
      items,
      line => {
        const row = rowOf(line);
        return row && { ...row, shoppingListId: listId };
      },
      (write, sent) => {
        // Nothing answers without an account. The rows are on the list by now,
        // so a line it gained none for added to one it showed.
        const before = toBuy;
        toBuy = countToBuy(listId);
        let ended: AddedBatch = {
          refused: [],
          updated: withoutAccount ? before + sent.length - toBuy : 0,
        };
        // Once, as the batch ended: the update runs for a refusal too.
        const report = (failed: boolean) =>
          onBatch?.(
            failed ? { refused: sent.map(({ id }) => id), updated: 0 } : ended,
          );
        return mutate({
          ...write,
          update: (cache, result) => {
            ended = answeredBatch(listId, sent, result.data) ?? ended;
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
  };

  /** Adds `lines` to the list in the app's values; resolves to the first refusal, or null. */
  const addLines = (
    listId: string,
    lines: readonly NewListLine[],
    fallback: string,
    onBatch?: (batch: AddedBatch) => void,
  ) => {
    const sent = newLines(lines, listId);
    return addRows(listId, sent.items, sent.rowOf, fallback, onBatch);
  };

  return {
    addRow,
    addRows,
    addLines,
    /** A batch is on its way to the server. */
    adding,
  };
}
