import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import { useSelectedHomeId } from '#store/useAppStore';

/**
 * The household a scan is for: the home its list belongs to, else the selected
 * one, which a scan for a pantry or a personal list is made in.
 */
export function useScanHomeId(listId: string | undefined) {
  const { shoppingList } = useShoppingListDetails(listId);
  const selectedHomeId = useSelectedHomeId();
  return shoppingList?.homeId ?? selectedHomeId;
}
