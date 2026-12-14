import { findHeldPantryItemDuplicate } from '#entities/pantryItem/pantryItemData';
import { heldPantryLocations } from '#features/pantry/offline/useRowPantry';
import { usePantryIntake } from '#features/pantry/hooks/usePantryIntake';
import { usePantryRestock } from '#features/pantry/hooks/usePantryRestock';
import { useUnitIndex } from '#entities/unit/unitData';
import { boughtAmountOf } from '#domain/stockAmount';

interface UseAddToPantryArgs {
  pantryId: string | undefined;
}

/**
 * Every write the add-to-pantry sheet performs; the sheet keeps the toast and
 * the in-flight set. The create is `usePantryIntake`, so the sheet's two entry
 * points cannot drift.
 */
export function useAddToPantry({ pantryId }: UseAddToPantryArgs) {
  const intake = usePantryIntake(pantryId);
  const units = useUnitIndex();

  const { restock } = usePantryRestock(pantryId);

  /** The pantry's storage locations, read once with no watcher. */
  const readStorageLocations = () =>
    pantryId ? heldPantryLocations(pantryId) : [];

  /**
   * The held stack a one-tap restocks: the one in the unit it would be added
   * in, else the item's oldest in any unit. The restock counts the package in
   * that stack's own unit, so a weighed stack takes it at its size.
   */
  const findCachedDuplicate = (
    itemId: string,
    unitId: string | null | undefined,
  ) =>
    (unitId
      ? findHeldPantryItemDuplicate(pantryId, {
          itemId,
          unitId,
        })
      : null) ?? findHeldPantryItemDuplicate(pantryId, { itemId });

  /** Restock the row by one of the product, as its stack counts it. */
  const restockItem = (
    pantryItemId: string,
    item: { id: string; name: string },
  ) =>
    restock(pantryItemId, {
      bought: { count: 1, item: { source: { id: item.id }, name: item.name } },
      present: 'none',
    });

  /**
   * The sheet adds one of a catalog item, in `unitId` where that unit counts,
   * else one package: a stack held by weight or volume takes it at its size.
   */
  const addItem = (
    itemId: string,
    itemName: string,
    unitId: string | null | undefined,
  ) => {
    const unit = unitId ? units.get(unitId) : undefined;
    return intake.addItem(itemName, {
      item: { id: itemId },
      amount: boughtAmountOf(1, {
        heldUnit: unit ? { id: unit.id, type: unit.type } : null,
      }),
    });
  };

  return {
    addItem,
    restockItem,
    readStorageLocations,
    findCachedDuplicate,
  };
}
