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
import { finishedStacksOf } from '#features/pantry/hooks/finishedFood';
import { useTranslation } from '#i18n';
import {
  bulkDeletePantryItemsWrite,
  deletePantryItemWrite,
} from '#features/pantry/offline/localWrites';
import { chunked } from '#utils/chunked';
import { presentFailure } from '#utils/errors/presentFailure';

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

  /**
   * Deletes a stack, and with a finished one the rest of its food.
   * @returns whether it is all gone — false when the server refused any.
   */
  const removeItem = async (itemId: string): Promise<boolean> => {
    if (!pantryId) {
      return false;
    }

    const inputs: RemoveItemInputs = { pantryId };
    const stacks = finishedStacksOf(itemId);
    if (stacks.length < 2) {
      const { status } = await deleteOne.send(
        { input: { id: itemId } },
        inputs,
      );
      return status !== 'failed';
    }
    let isGone = true;
    for (const page of chunked(stacks, STACKS_PER_DELETE)) {
      const { status, refusedElement } = await deleteMany.send(
        { input: { ids: page.map(({ id }) => id) } },
        inputs,
      );
      if (refusedElement) presentFailure(refusedElement);
      if (status === 'failed' || refusedElement) isGone = false;
    }
    return isGone;
  };

  return { removeItem };
}
