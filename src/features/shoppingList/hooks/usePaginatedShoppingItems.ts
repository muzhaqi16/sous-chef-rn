import { useEffect } from 'react';
import type { ConnectionData } from '#hooks/utils/useConnectionData';
import type { HookReturn } from '#hooks/utils/types';
import type { ShoppingListItemRow } from '#entities/shoppingList/listRows.generated';
import { useRowListLines } from '#features/shoppingList/offline/useRowListLines';
import { endSpansAtPaint } from '#utils/measureMarks';

/** A line as the list shows it; the row reads the rest by `id`. */
export type ShoppingListItemNode = { __typename: 'ShoppingListItem' } & Pick<
  ShoppingListItemRow,
  | 'id'
  | 'itemName'
  | 'quantity'
  | 'quantityInput'
  | 'version'
  | 'updatedAt'
  | 'category'
  | 'notes'
  | 'unitName'
  | 'sortOrder'
  | 'storeDepartment'
  | 'storeDepartmentOverride'
  | 'shoppingList'
  | 'purchaseInfo'
  | 'unit'
  | 'priceEstimate'
  | 'suggestedPrice'
  | 'item'
>;

interface UsePaginatedShoppingItemsOptions {
  listId: string | null | undefined;
  skip?: boolean;
}

interface PaginatedShoppingItemsState {
  unpurchased: ConnectionData<ShoppingListItemNode>;
  purchased: ConnectionData<ShoppingListItemNode>;
  loading: boolean;
  error: Error | undefined;
  isTransitioning: boolean;
}

interface PaginatedShoppingItemsActions {
  refetch: () => Promise<void>;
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
