import { activeShoppingListId } from '#features/shoppingList/domain/activeList';
import { selectedShoppingListId, showShoppingList } from '#store/accessors';
import { heldListsToShop } from './useRowListReads';

/**
 * Shows a list again that a refused write had taken off the screen, unless the
 * person has opened another since. `takenOff` names those that write took off:
 * without them, the app shows the default or first by itself.
 */
export function showListAgain(
  id: string,
  takenOff: readonly string[] = [id],
): void {
  const others = heldListsToShop().filter(list => !takenOff.includes(list.id));
  const shown = selectedShoppingListId();
  if (shown === null || shown === activeShoppingListId(others, null)) {
    showShoppingList(id);
  }
}
