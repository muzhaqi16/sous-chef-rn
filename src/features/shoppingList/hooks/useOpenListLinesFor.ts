import type { DataState } from '#hooks/data/useDataState';
import { useRowListLines } from '#features/shoppingList/offline/useRowListLines';
import type { ShoppingListItemNode } from './usePaginatedShoppingItems';

/** The list's open lines naming one of `itemIds`, from the lines the device holds. */
export function useOpenListLinesFor(
  listId: string | undefined,
  itemIds: readonly string[],
): {
  lines: ShoppingListItemNode[];
  loading: boolean;
  /** Some lines naming `itemIds` went unread; the device holds every line. */
  incomplete: boolean;
  state: DataState;
  retry: () => void;
} {
  const asking = !!listId && itemIds.length > 0;
  const { state, actions } = useRowListLines(asking ? listId : null);
  const wanted = new Set(itemIds);
  return {
    lines: state.unpurchased.items.filter(
      line => !!line.item && wanted.has(line.item.id),
    ),
    loading: state.loading,
    incomplete: false,
    state: state.loading ? 'loading' : 'ready',
    retry: () => {
      void actions.refetch();
    },
  };
}
