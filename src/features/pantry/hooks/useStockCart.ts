import {
  useAddPantryItemToShoppingList,
  type StackToRestock,
} from '#features/pantry/hooks/useAddPantryItemToShoppingList';
import { useLowStockListPicker } from '#features/pantry/hooks/useLowStockListPicker';
import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import { useShoppingListPermissions } from '#features/shoppingList/hooks/useShoppingListPermissions';
import { useShoppingListsLite } from '#features/shoppingList/hooks/useShoppingListsLite';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import {
  useSelectedHomeId,
  useSelectedShoppingListId,
  useUser,
} from '#store/useAppStore';

interface Options {
  /** The rows on screen, which the cart for all of them adds. */
  rows: () => readonly StackToRestock[];
  /** Reads no list while a screen draws no cart. */
  skip?: boolean;
}

/**
 * The cart of a list of stacks: adds one, or all, to the chosen shopping list,
 * asking which where none is. `sheet` is what asks.
 */
export function useStockCart({ rows, skip = false }: Options) {
  const { t } = useTranslation('pantry');
  const homeId = useSelectedHomeId();
  const selectedListId = useSelectedShoppingListId();
  const user = useUser();
  const { shoppingList } = useShoppingListDetails(
    skip ? undefined : selectedListId ?? undefined,
  );
  const permissions = useShoppingListPermissions(shoppingList, user?.id);
  const { addToList, addAllToList } = useAddPantryItemToShoppingList();
  const { lists, state, refetch } = useShoppingListsLite({ skip });
  const picker = useLowStockListPicker({
    addAllToList,
    rows,
    homeId: homeId ?? undefined,
  });

  const addTo = async (listId: string, stack: StackToRestock) => {
    const { outcome } = await addToList(listId, stack);
    if (outcome === 'reverted') {
      alertService.alert(
        t('labels.error'),
        t('filteredPantry.addToShoppingFailed'),
      );
    }
  };

  // The cart writes to a shopping list, so that list's permission decides, and
  // only a known refusal withholds it: a list still loading or not chosen yet
  // is what the cart asks about.
  const isRefused = permissions.resolved && !permissions.canAddItems;

  return {
    isOffered: !skip && !isRefused,
    add: (stack: StackToRestock) => {
      if (selectedListId) void addTo(selectedListId, stack);
      else picker.openForRow(stack);
    },
    addAll: picker.openForAll,
    busy: picker.busy,
    sheet: {
      visible: picker.pickerVisible,
      shoppingLists: lists,
      listsState: state,
      onRetryLists: () => {
        void refetch();
      },
      creatingList: picker.busy,
      onListSelected: picker.handleListSelected,
      onCreateListAndAdd: picker.handleCreateListAndAdd,
      onDismiss: picker.dismissPicker,
    },
  };
}
