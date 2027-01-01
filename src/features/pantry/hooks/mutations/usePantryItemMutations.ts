/**
 * Removal only. Edits go through `useUpdatePantryItem`; adds go through
 * `AddToPantrySheet` / `usePantryItemSubmission`, which own the
 * DuplicatePantryItemError restock/force-add recovery every add path requires.
 */

import type { RemoveItemInputs } from '#features/pantry/offline/localWrites';
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { pantryItemsNow } from '#entities/pantryItem/pantryItemData';
import { finishedStacksOf } from '#features/pantry/hooks/finishedFood';
import { useTranslation } from '#i18n';
import {
  bulkDeletePantryItemsWrite,
  deletePantryItemWrite,
} from '#features/pantry/offline/localWrites';
import { chunked } from '#utils/chunked';
import { refusedNames } from '#utils/errors/refusedNames';
import { presentFailure } from '#services/presentFailure';

/** The API's cap on one bulk delete. */
const STACKS_PER_DELETE = 100;

interface UsePantryItemMutationsOptions {
  pantryId: string | undefined;
}

export function usePantryItemMutations({
  pantryId,
}: UsePantryItemMutationsOptions) {
  const { t } = useTranslation('pantry');

  const settle: WriteSettle = {
    fallback: t('errors.deleteItemFailed'),
    removal: true,
  };
  const deleteOne = useLocalWrite(deletePantryItemWrite, settle);
  const deleteMany = useLocalWrite(bulkDeletePantryItemsWrite, settle);

  /** Deletes the stacks and returns how many went; a refusal is told as it comes. */
  const removeItems = async (ids: readonly string[]): Promise<number> => {
    const [first] = ids;
    if (!pantryId || first === undefined) return 0;
    const inputs: RemoveItemInputs = { pantryId };
    if (ids.length === 1) {
      const { status } = await deleteOne.send({ input: { id: first } }, inputs);
      return status === 'failed' ? 0 : 1;
    }
    let count = 0;
    for (const page of chunked(ids, STACKS_PER_DELETE)) {
      const { status, refusedElement, refusedElements } = await deleteMany.send(
        { input: { ids: page } },
        inputs,
      );
      if (refusedElement && refusedElements) {
        // Each is back among the rows by now, so it still has its name.
        const body = refusedNames(
          refusedElements,
          at => pantryItemsNow(page.slice(at, at + 1))[0]?.name,
        );
        presentFailure({ ...refusedElement, body });
      }
      if (status !== 'failed') {
        count += page.length - (refusedElements?.size ?? 0);
      }
    }
    return count;
  };

  /**
   * Deletes a stack, and with a finished one the rest of its food.
   * @returns whether it is all gone — false when the server refused any.
   */
  const removeItem = async (itemId: string): Promise<boolean> => {
    const stacks = finishedStacksOf(itemId);
    const ids = stacks.length < 2 ? [itemId] : stacks.map(({ id }) => id);
    return (await removeItems(ids)) === ids.length;
  };

  return { removeItem, removeItems };
}
