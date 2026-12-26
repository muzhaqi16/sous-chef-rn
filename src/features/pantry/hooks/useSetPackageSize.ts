import type { Amount } from '#domain/measure';
import { useUpdatePantryItem } from '#features/pantry/offline/pantryData';

/**
 * Records what one package of a stack holds, which weighs the packages already
 * held. Resolves whether it stands or waits to be sent; a refusal says so.
 */
export function useSetPackageSize(): (
  pantryItemId: string,
  size: Amount,
) => Promise<boolean> {
  const { updatePantryItem } = useUpdatePantryItem();
  return (pantryItemId, { quantity, unitId }) =>
    updatePantryItem(pantryItemId, {
      netWeight: quantity,
      netWeightUnitId: unitId,
    });
}
