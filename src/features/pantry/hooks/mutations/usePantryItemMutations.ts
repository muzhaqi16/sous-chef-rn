/**
 * Removal only. Edits go through `useUpdatePantryItem`; adds go through
 * `AddToPantrySheet` / `usePantryItemSubmission`, which own the
 * DuplicatePantryItemError restock/force-add recovery every add path requires.
 */

import type { RemoveItemInputs } from '#features/pantry/offline/localWrites';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { deletePantryItemWrite } from '#features/pantry/offline/localWrites';

interface UsePantryItemMutationsOptions {
  pantryId: string | undefined;
}

export function usePantryItemMutations({
  pantryId,
}: UsePantryItemMutationsOptions) {
  const { t } = useTranslation('pantry');

  const deleteItem = useLocalWrite(deletePantryItemWrite, {
    fallback: t('errors.deleteItemFailed'),
    removal: true,
  });

  /** @returns whether the item is gone — false when the server refused it. */
  const removeItem = async (itemId: string): Promise<boolean> => {
    if (!pantryId) {
      return false;
    }

    const inputs: RemoveItemInputs = { pantryId };
    const settled = await deleteItem.send({ input: { id: itemId } }, inputs);
    return settled.status !== 'failed';
  };

  return { removeItem };
}
