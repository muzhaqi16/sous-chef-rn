import { isListShownUnasked, showShoppingList } from '#store/accessors';

/**
 * Shows a list again that a refused write had taken off the screen, unless the
 * person has opened another since.
 */
export function showListAgain(id: string): void {
  if (isListShownUnasked()) showShoppingList(id);
}
