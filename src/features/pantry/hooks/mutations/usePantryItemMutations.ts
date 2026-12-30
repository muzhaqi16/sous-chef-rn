/**
 * Removal only. Edits go through `useUpdatePantryItem`; adds go through
 * `AddToPantrySheet` / `usePantryItemSubmission`, which own the
 * DuplicatePantryItemError restock/force-add recovery every add path requires.
 */

import type { RemoveItemInputs } from '#features/pantry/offline/localWrites';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useFinishedFood } from '#features/pantry/hooks/useFinishedFood';
import { useTranslation } from '#i18n';
import { deletePantryItemWrite } from '#features/pantry/offline/localWrites';

interface UsePantryItemMutationsOptions {
  pantryId: string | undefined;
}

export function usePantryItemMutations({
  pantryId,
}: UsePantryItemMutationsOptions) {
  const { t } = useTranslation('pantry');
  const { stacksOf } = useFinishedFood();

  const deleteItem = useLocalWrite(deletePantryItemWrite, {
    fallback: t('errors.deleteItemFailed'),
    removal: true,
  });

  /**
   * Deletes a stack, and with a finished one the rest of its food.
   * @returns whether it is all gone — false when the server refused any.
   */
  const removeItem = async (itemId: string): Promise<boolean> => {
    if (!pantryId) {
      return false;
    }

    const inputs: RemoveItemInputs = { pantryId };
    const others = stacksOf(itemId).filter(({ id }) => id !== itemId);
    // Its own row goes last: until then it stands for the others in the list.
    const settled = await Promise.all(
      [...others.map(({ id }) => id), itemId].map(id =>
        deleteItem.send({ input: { id } }, inputs),
      ),
    );
    return settled.every(({ status }) => status !== 'failed');
  };

  return { removeItem };
}
