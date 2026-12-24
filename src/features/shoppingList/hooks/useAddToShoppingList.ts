import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { useTranslation } from '#i18n';

/** Whether the row survived. The caller owns the toast and the animation. */
export type AddItemOutcome = 'kept' | 'reverted';

interface NewItem {
  itemId: string;
  itemName: string;
  unitId?: string;
}

interface UseAddToShoppingListArgs {
  shoppingListId: string | undefined;
}

/** The add-to-list sheet's one-tap add of a catalog item. */
export function useAddToShoppingList({
  shoppingListId,
}: UseAddToShoppingListArgs) {
  const { t } = useTranslation('shoppingList');

  const { addRow } = useAddShoppingRows();

  const addItem = async ({
    itemId,
    itemName,
    unitId,
  }: NewItem): Promise<AddItemOutcome> => {
    if (!shoppingListId) return 'reverted';
    const { outcome } = await addRow({
      listId: shoppingListId,
      row: { itemName, unitId },
      line: {
        item: { itemId },
        quantity: null,
        unit: unitId ? { id: unitId } : undefined,
      },
      fallback: t('errors.addItemFailed'),
    });
    return outcome;
  };

  return { addItem };
}
