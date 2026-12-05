import { feedEngine } from '#apollo/feed/feedEngine';
import type { PantryItemRow } from '#entities/pantryItem/pantryRows.generated';
import { useStackRow } from '../useStackRow';
import { useDataState, type DataState } from '#hooks/data/useDataState';

/** The stack an open action modal acts on, read live from its row. */
export function usePantryActionItem(pantryItemId: string | null | undefined): {
  pantryItem: PantryItemRow | null;
  state: DataState;
  retry: () => void;
} {
  const pantryItem = useStackRow(pantryItemId ?? null);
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
