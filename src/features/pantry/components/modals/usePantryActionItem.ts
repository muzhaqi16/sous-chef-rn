import { feedEngine } from '#apollo/feed/feedEngine';
import {
  withItsUnit,
  type StackWithUnit,
} from '#entities/pantryItem/domain/pantryItem';
import {
  narrowedTo,
  type PackagesHeld,
  packagesIn,
} from '#entities/pantryItem/domain/packages';
import {
  usePantryItem,
  usePantryItemBatches,
} from '#entities/pantryItem/pantryItemData';
import type { UsedBatch } from '#features/pantry/types';
import { useDataState, type DataState } from '#hooks/app/useDataState';

/** The stack an open action modal acts on, read live from the device. */
export function usePantryActionItem(
  pantryItemId: string | null | undefined,
  batch: UsedBatch | null,
): {
  pantryItem: StackWithUnit | null;
  /** What the action takes from: the stack, or the one batch it is on. */
  stock: StackWithUnit | null;
  /** The packages in that stock. */
  packages: PackagesHeld | null;
  state: DataState;
  retry: () => void;
} {
  const held = usePantryItem(pantryItemId ?? null);
  // An action works in the stack's unit, which can land after the stack.
  const pantryItem = withItsUnit(held);
  const batches = usePantryItemBatches(pantryItemId ?? null);
  const stock =
    pantryItem && batch ? narrowedTo(pantryItem, batch) : pantryItem;
  const state = useDataState({
    loading: !!held && !pantryItem,
    hasResult: !!pantryItem,
    isEmpty: false,
    skipped: !pantryItemId,
  });

  return {
    pantryItem,
    stock,
    // One batch alone is counted by its own quantity.
    packages: stock && packagesIn(stock, batch ? [] : batches),
    state,
    retry: () => {
      feedEngine.catchUp();
    },
  };
}
