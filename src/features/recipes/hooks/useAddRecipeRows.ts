import { toastService } from '#services/toastService';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import type { RecipeShoppingRow } from '#features/recipes/utils/recipeShoppingRows';

/** What became of the rows sent: every row is added, updated or refused. */
export interface AddOutcome {
  added: number;
  updated: number;
  /** The minted ids of the rows that did not land, alone or with their slice. */
  refused: ReadonlySet<string>;
  /** A slice failed, and its message is already shown. */
  failed: boolean;
}

/**
 * The one door from a recipe to a list: a batch add whose rows the device
 * derives and mints, so it queues and replays. Resolves to what became of the
 * rows; a failure is shown.
 */
export function useAddRecipeRows() {
  const { addRows: sendRows } = useAddShoppingRows();

  /** Sends derived rows and resolves to what became of them, a failure shown. */
  const addRows = async (
    listId: string,
    rows: readonly RecipeShoppingRow[],
    fallback: string,
  ): Promise<AddOutcome> => {
    let updated = 0;
    const refused = new Set<string>();
    const displays = new Map(rows.map(row => [row.input.id, row.display]));
    const failure = await sendRows(
      listId,
      rows.map(row => row.input),
      line => {
        const display = displays.get(line.id);
        return display
          ? {
              id: line.id,
              itemName: display.itemName,
              quantity: display.quantity,
              quantityInput: null,
              unitLabel: display.unitName,
              categoryName: null,
              itemId: display.itemId,
              unitId: undefined,
            }
          : null;
      },
      fallback,
      batch => {
        updated += batch.updated;
        for (const id of batch.refused) refused.add(id);
      },
    );
    if (failure) toastService.error(failure.body);
    // A queued row has no answer yet and replays on reconnect: it counts as added.
    return {
      added: rows.length - updated - refused.size,
      updated,
      refused,
      failed: failure !== null,
    };
  };

  return addRows;
}
