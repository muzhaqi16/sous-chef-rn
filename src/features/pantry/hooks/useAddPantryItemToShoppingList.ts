import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { useUnitIndex } from '#entities/unit/unitData';
import { amountToRestock } from '#features/pantry/domain/amountToRestock';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { useTranslation } from '#i18n';
import { unitLabel } from '#utils/formatQuantity';
import { generateEntityId } from '#utils/generateEntityId';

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

type AddToShoppingList = ReturnType<typeof useAddPantryItemToShoppingList>;

export type AddAllToList = AddToShoppingList['addAllToList'];

/**
 * Puts what a stack is short of on a shopping list, held until the server
 * answers. The list is per call, since one screen adds a row to the selected
 * list and every row to a list picked in the moment. The caller owns the copy
 * for a failure.
 */
export function useAddPantryItemToShoppingList() {
  const { t } = useTranslation('pantry');
  const { addRow, addRows } = useAddShoppingRows();
  const units = useUnitIndex();

  /** The line `stack` asks for, and the row it shows until the server answers. */
  const lineFor = ({
    itemId,
    name,
    unitId,
    unit,
    ...levels
  }: StackToRestock) => {
    const quantity = amountToRestock(levels, units.get(unitId) ?? null);
    return {
      row: {
        itemName: name,
        ...(quantity !== null && {
          quantity,
          unitId,
          unitLabel: unitLabel(unit, { quantity }),
        }),
      },
      line: {
        // The catalog item, never the stack: the API resolves it as one.
        item: { itemId },
        ...(quantity !== null && { quantity, unit: { id: unitId } }),
      },
    };
  };

  const addToList = (shoppingListId: string, stack: StackToRestock) =>
    addRow({
      listId: shoppingListId,
      ...lineFor(stack),
      fallback: t('errors.addItemFailed'),
    });

  /** Resolves to how many of `stacks` were added, or their add queued. */
  const addAllToList = async (
    shoppingListId: string,
    stacks: readonly StackToRestock[],
  ): Promise<number> => {
    const adds = stacks.map(stack => {
      const { row, line } = lineFor(stack);
      const id = generateEntityId();
      return { ...line, id, row: { ...row, id } };
    });
    let refused = 0;
    await addRows(
      shoppingListId,
      adds,
      ({ row }) => row,
      t('errors.addItemFailed'),
      batch => {
        refused += batch.refused.length;
      },
    );
    return adds.length - refused;
  };

  return { addToList, addAllToList };
}
