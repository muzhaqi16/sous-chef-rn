import { feedEngine } from '#apollo/feed/feedEngine';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { useDataState, type DataState } from '#hooks/data/useDataState';

/** The stack an open action modal acts on, read live from the device. */
export function usePantryActionItem(pantryItemId: string | null | undefined): {
  pantryItem: PantryItem | null;
  state: DataState;
  retry: () => void;
} {
  const pantryItem = usePantryItem(pantryItemId ?? null);
  const state = useDataState({
    loading: false,
    hasResult: !!pantryItem,
    isEmpty: false,
    skipped: !pantryItemId,
  });

  return {
    pantryItem,
    state,
    retry: () => {
      feedEngine.catchUp();
    },
  };
}
