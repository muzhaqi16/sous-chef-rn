import {
  awaitsPantry,
  type ListedLine,
} from '#entities/shoppingList/domain/listLine';
import type { StoreCorrection } from '#features/shoppingList/domain/boughtByStore';
import { useBatchMoveToPantry } from './useBatchMoveToPantry';
import { useStoreCorrection } from './useStoreCorrection';

interface MoveAllToPantryOptions {
  listId: string | undefined;
  boughtLines: readonly ListedLine[];
  /** Whether lines may come off the list now; else the moved ones stay. */
  canRemoveItems: boolean;
}

/** Puts a list's bought lines away together, each at the store it was bought at. */
export function useMoveAllToPantry({
  listId,
  boughtLines,
  canRemoveItems,
}: MoveAllToPantryOptions) {
  const toPutAway = boughtLines.filter(awaitsPantry);
  const { batchMoveToPantry, loading } = useBatchMoveToPantry({
    currentListId: listId,
    purchasedItems: toPutAway,
    canRemoveItems,
  });
  const { correct, homeId, canCorrect } = useStoreCorrection(listId, {
    puttingAway: true,
  });

  /**
   * Corrects the stores, then moves. Resolves the correction refused, with
   * nothing moved; `onMoving` runs once none was.
   */
  const moveAll = async (
    corrections: readonly StoreCorrection[],
    onMoving: () => void,
  ): Promise<StoreCorrection | null> => {
    for (const correction of corrections) {
      const { lineIds, store } = correction;
      if (!(await correct(lineIds, store))) return correction;
    }
    onMoving();
    await batchMoveToPantry();
    return null;
  };

  return { toPutAway, moveAll, moving: loading, homeId, canCorrect };
}
