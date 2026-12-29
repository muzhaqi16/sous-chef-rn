import type { StackToRestock } from '#features/pantry/hooks/useAddPantryItemToShoppingList';
import { createActionsContext } from '#hooks/utils/createActionsContext';

export interface FilteredItemsActions {
  handleAddToList?: (stack: StackToRestock) => void;
}

const context = createActionsContext<FilteredItemsActions>(
  'FilteredItemsActionsProvider',
);

export const FilteredItemsActionsProvider = context.Provider;
export const useFilteredItemsActions = context.useActions;
