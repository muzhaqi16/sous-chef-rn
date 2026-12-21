import type { DataState } from '#hooks/app/useDataState';
import { useRowListLines } from '#features/shoppingList/offline/useRowListLines';
import type { ListedLine } from '#entities/shoppingList/domain/listLine';

/**
 * The list's lines to buy naming one of `itemIds`, from the lines the device
 * holds. With `unstocked`, first the lines ticked whose stock has not reached
 * the pantry: a purchase of them settles those before any still to buy.
 */
export function useOpenListLinesFor(
  listId: string | undefined,
  itemIds: readonly string[],
  { unstocked = false }: { unstocked?: boolean } = {},
): {
  lines: ListedLine[];
  loading: boolean;
  /** Some lines naming `itemIds` went unread; the device holds every line. */
  incomplete: boolean;
  state: DataState;
  retry: () => void;
} {
  const asking = !!listId && itemIds.length > 0;
  const { state, actions } = useRowListLines(asking ? listId : null);
  const wanted = new Set(itemIds);
  const ticked = unstocked
    ? state.purchased.items.filter(line => !line.purchaseInfo.movedToPantryAt)
    : [];
  return {
    lines: [...ticked, ...state.unpurchased.items].filter(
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
