import { feedEngine } from '#apollo/feed/feedEngine';
import { useStackFragment } from '../useStackFragment';
import { useHomeDefaultPantryId } from '#features/home/screens/useHomeDefaultPantryId';
import { usePantryRead } from '#features/pantry/hooks/usePantryRead';
import { PantryItemForm_PantryItemFragmentDoc } from './PantryItemForm.generated';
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

  const liveItem = useStackFragment({
    fragment: PantryItemForm_PantryItemFragmentDoc,
    fragmentName: 'PantryItemForm_pantryItem',
    id: itemId ?? null,
  });
  const existingPantryItem = liveItem.complete ? liveItem.data : null;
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
