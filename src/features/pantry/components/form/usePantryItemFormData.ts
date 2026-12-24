import { useState } from 'react';
import { feedEngine } from '#apollo/feed/feedEngine';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { withItsUnit } from '#entities/pantryItem/domain/pantryItem';
import { useHomeDefaultPantryId } from '#features/home/screens/useHomeDefaultPantryId';
import { usePantryRead } from '#features/pantry/hooks/usePantryRead';
import { packagesSeenOf } from '#features/pantry/offline/pantryData';
import { useIsCreateUnconfirmed } from '#hooks/offline/useIsCreateUnconfirmed';
import { useDataState } from '#hooks/app/useDataState';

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

  const held = usePantryItem(itemId ?? null);
  // The form edits in the stack's unit, which can land after the stack.
  const existingPantryItem = withItsUnit(held);
  // Taken once, as the form first shows the stack: a date set in it is for the
  // packages there were then.
  const [packagesSeen, setPackagesSeen] = useState<readonly string[] | null>();
  if (existingPantryItem && packagesSeen === undefined) {
    setPackagesSeen(packagesSeenOf(existingPantryItem.id));
  }
  // A stack the device does not hold is a miss, never "not found".
  const itemState = useDataState({
    loading: !!held && !existingPantryItem,
    hasResult: !!existingPantryItem,
    isEmpty: false,
  });

  const currentPantryId =
    selectedPantryId ?? defaultPantryId ?? existingPantryItem?.pantryId;

  const { data: pantryData } = usePantryRead(currentPantryId);
  const storageLocations = pantryData?.storageLocations ?? [];

  return {
    existingPantryItem,
    packagesSeen,
    isUnconfirmed,
    currentPantryId,
    storageLocations,
    itemState,
    retry: () => {
      feedEngine.catchUp();
    },
  };
}
