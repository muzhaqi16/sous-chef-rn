import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { useUnitIndex } from '#entities/unit/unitData';
import { amountToRestock } from '#features/pantry/domain/amountToRestock';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { useTranslation } from '#i18n';
import { unitLabel } from '#utils/formatQuantity';

/** What an add to a list reads of the stack to buy again. */
export type StackToRestock = Pick<
  PantryItem,
  | 'itemId'
  | 'name'
  | 'unitId'
  | 'unit'
  | 'heldQuantity'
  | 'minQuantity'
  | 'restockQuantity'
>;

export type AddToList = ReturnType<
  typeof useAddPantryItemToShoppingList
>['addToList'];

/**
 * Puts what a stack is short of on a shopping list, held until the server
 * answers. The list is per call, since one screen adds a row to the selected
 * list and every row to a list picked in the moment. The caller owns the copy
 * for a failure.
 */
export function useAddPantryItemToShoppingList() {
  const { t } = useTranslation('pantry');
  const { addRow } = useAddShoppingRows();
  const units = useUnitIndex();

  const addToList = (shoppingListId: string, stack: StackToRestock) => {
    const { itemId, name, unitId } = stack;
    const quantity = amountToRestock(stack, units.get(unitId) ?? null);
    return addRow({
      listId: shoppingListId,
      row: {
        itemName: name,
        ...(quantity !== null && {
          quantity,
          unitId,
          unitLabel: unitLabel(stack.unit, { quantity }),
        }),
      },
      line: {
        // The catalog item, never the stack: the API resolves it as one.
        item: { itemId },
        ...(quantity !== null && { quantity, unit: { id: unitId } }),
      },
      fallback: t('errors.addItemFailed'),
    });
  };

  return { addToList };
}
