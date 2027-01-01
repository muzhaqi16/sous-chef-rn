import {
  useAddPantryItemToShoppingList,
  type StackToRestock,
} from '#features/pantry/hooks/useAddPantryItemToShoppingList';
import { useLowStockListPicker } from '#features/pantry/hooks/useLowStockListPicker';
import { useActiveShoppingListId } from '#features/shoppingList/hooks/useActiveShoppingListId';
import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import { useShoppingListPermissions } from '#features/shoppingList/hooks/useShoppingListPermissions';
import { useShoppingListsLite } from '#features/shoppingList/hooks/useShoppingListsLite';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useSelectedHomeId, useUser } from '#store/useAppStore';

interface Options {
  /** The rows on screen, which the cart for all of them adds. */
  rows: () => readonly StackToRestock[];
  /** Reads no list while a screen draws no cart. */
  skip?: boolean;
}

/**
 * The cart of a list of stacks: adds one to the shopping list the person works
 * in, naming it, and all to one they pick, as one is where there is no list yet.
 * `sheet` is what asks.
 */
export function useStockCart({ rows, skip = false }: Options) {
  const { t } = useTranslation('pantry');
  const homeId = useSelectedHomeId();
  const user = useUser();
  const { lists, state, refetch } = useShoppingListsLite({ skip });
  const listId = useActiveShoppingListId(lists);
  const { shoppingList } = useShoppingListDetails(listId);
  const permissions = useShoppingListPermissions(shoppingList, user?.id);
  const { addToList, addAllToList, adding } = useAddPantryItemToShoppingList();
  const picker = useLowStockListPicker({
    addAllToList,
    rows,
    lists,
    homeId: homeId ?? undefined,
  });

  const addTo = async (
    { id, name }: (typeof lists)[number],
    stack: StackToRestock,
  ) => {
    const { failure } = await addToList(id, stack);
    if (failure) alertService.alert(failure.title, failure.body);
    else {
      toastService.success(
        t('toasts.addedItemsToList', { count: 1, listName: name }),
      );
    }
  };

  return {
    /**
     * Why the cart can't run: the list it writes to takes nothing from the
     * person. Only a known refusal says so: with no list yet, the cart asks.
     */
    refusal:
      shoppingList && permissions.resolved && !permissions.canAddItems
        ? t('cart.noAddPermission', { listName: shoppingList.name })
        : undefined,
    add: (stack: StackToRestock) => {
      const list = lists.find(({ id }) => id === listId);
      if (list) void addTo(list, stack);
      else picker.openForRow(stack);
    },
    /** An add is on its way. */
    isAdding: adding,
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
