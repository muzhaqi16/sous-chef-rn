import { feedEngine } from '#apollo/feed/feedEngine';
import {
  withItsUnit,
  type StackWithUnit,
} from '#entities/pantryItem/domain/pantryItem';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { useDataState, type DataState } from '#hooks/app/useDataState';

/** The stack an open action modal acts on, read live from the device. */
export function usePantryActionItem(pantryItemId: string | null | undefined): {
  pantryItem: StackWithUnit | null;
  state: DataState;
  retry: () => void;
} {
  const held = usePantryItem(pantryItemId ?? null);
  // An action works in the stack's unit, which can land after the stack.
  const pantryItem = withItsUnit(held);
  const state = useDataState({
    loading: !!held && !pantryItem,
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
