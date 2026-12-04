import { feedEngine } from '#apollo/feed/feedEngine';
import { useStackFragment } from '../useStackFragment';
import {
  PantryActionModal_PantryItemFragmentDoc,
  type PantryActionModal_PantryItemFragment,
} from '#features/pantry/components/modals/PantryActionModal.generated';
import { useDataState, type DataState } from '#hooks/data/useDataState';

/** The stack an open action modal acts on, read live from its row. */
export function usePantryActionItem(pantryItemId: string | null | undefined): {
  pantryItem: PantryActionModal_PantryItemFragment | null;
  state: DataState;
  retry: () => void;
} {
  const { data, complete } = useStackFragment({
    fragment: PantryActionModal_PantryItemFragmentDoc,
    fragmentName: 'PantryActionModal_pantryItem',
    id: pantryItemId ?? null,
  });

  const pantryItem = pantryItemId && complete ? data : null;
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
