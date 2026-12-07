import { feedEngine } from '#apollo/feed/feedEngine';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { useHomeDefaultPantryId } from '#features/home/screens/useHomeDefaultPantryId';
import { usePantryRead } from '#features/pantry/hooks/usePantryRead';
import { useIsCreateUnconfirmed } from '#hooks/offline/useIsCreateUnconfirmed';
import { useDataState } from '#hooks/data/useDataState';

interface UsePantryItemFormDataArgs {
  itemId: string | null | undefined;
  selectedHomeId: string | null | undefined;
  selectedPantryId: string | null | undefined;
}

/** Everything the pantry item form reads: the item, its home, its pantry. */
export function usePantryItemFormData({
  itemId,
  selectedHomeId,
  selectedPantryId,
}: UsePantryItemFormDataArgs) {
  const defaultPantryId = useHomeDefaultPantryId(selectedHomeId ?? null);
  const isUnconfirmed = useIsCreateUnconfirmed(itemId);

  const existingPantryItem = usePantryItem(itemId ?? null);
  // A stack the device does not hold is a miss, never "not found".
  const itemState = useDataState({
    loading: false,
    hasResult: !!existingPantryItem,
    isEmpty: false,
  });

  const currentPantryId =
    selectedPantryId ?? defaultPantryId ?? existingPantryItem?.pantryId;

  const { data: pantryData } = usePantryRead(currentPantryId);
  const storageLocations = pantryData?.storageLocations ?? [];

  return {
    existingPantryItem,
    isUnconfirmed,
    currentPantryId,
    storageLocations,
    itemState,
    retry: () => {
      feedEngine.catchUp();
    },
  };
}
