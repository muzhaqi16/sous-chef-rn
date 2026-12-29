import { useState } from 'react';
import { piecesToOpen } from '#entities/pantryItem/domain/packages';
import {
  batchesOfStackNow,
  pantryItemsNow,
  useOpenPantryItemBatch,
} from '#entities/pantryItem/pantryItemData';

/**
 * Marks a batch opened today: at once where that says what was opened, else
 * once the person says how many of its pieces were (`OpenedCountSheet`).
 */
export function useBatchOpening(pantryItemId: string) {
  const { openBatch } = useOpenPantryItemBatch();
  const [openingBatchId, setOpeningBatchId] = useState<string | null>(null);

  const openToday = (batchId: string) => {
    const [stack] = pantryItemsNow([pantryItemId]);
    const batch = batchesOfStackNow(pantryItemId).find(
      ({ id }) => id === batchId,
    );
    if (stack && batch && piecesToOpen(stack, batch) !== null) {
      setOpeningBatchId(batchId);
      return;
    }
    void openBatch(batchId);
  };

  return { openToday, openingBatchId, setOpeningBatchId, openBatch };
}
