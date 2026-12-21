import { useEffect } from 'react';
import type { ConnectionData } from '#hooks/utils/useConnectionData';
import type { HookReturn } from '#hooks/utils/types';
import type { ListedLine } from '#entities/shoppingList/domain/listLine';
import { useRowListLines } from '#features/shoppingList/offline/useRowListLines';
import { endSpansAtPaint } from '#utils/measureMarks';
import type { RefreshOutcome } from '#utils/refreshOutcome';

interface UsePaginatedShoppingItemsOptions {
  listId: string | null | undefined;
  skip?: boolean;
}

interface PaginatedShoppingItemsState {
  unpurchased: ConnectionData<ListedLine>;
  purchased: ConnectionData<ListedLine>;
  loading: boolean;
  error: Error | undefined;
  isTransitioning: boolean;
}

interface PaginatedShoppingItemsActions {
  refetch: () => Promise<RefreshOutcome>;
}

type UsePaginatedShoppingItemsResult = HookReturn<
  PaginatedShoppingItemsState,
  PaginatedShoppingItemsActions
>;

/** The list's lines, each tab whole, from the rows the device holds. */
export function usePaginatedShoppingItems({
  listId,
  skip = false,
}: UsePaginatedShoppingItemsOptions): UsePaginatedShoppingItemsResult {
  const result = useRowListLines(skip ? null : listId ?? null);
  const { purchased, unpurchased } = result.state;
  // A measuring build's tick span ends once the line shows on its new side.
  useEffect(() => {
    endSpansAtPaint('tickToPaint', 'bought', purchased.items);
    endSpansAtPaint('tickToPaint', 'toBuy', unpurchased.items);
  }, [purchased.items, unpurchased.items]);
  return result;
}
