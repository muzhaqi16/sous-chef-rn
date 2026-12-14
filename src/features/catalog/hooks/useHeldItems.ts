import type { HeldItem } from '#domain/items/itemSuggestion';
import { useStackedItems } from '#entities/pantryItem/pantryItemData';
import { useRecipeLineItems } from '#entities/recipe/recipeData';
import { useListedItems } from '#entities/shoppingList/shoppingListData';
import { dedupeById } from '#utils/dedupeById';

/**
 * Each catalog item the held rows name, once: pantry stacks first, then list
 * lines, then recipe lines, each with the unit and brand its row holds.
 */
export function useHeldItems(): readonly HeldItem[] {
  const stacked = useStackedItems();
  const listed = useListedItems();
  const recipeLines = useRecipeLineItems();
  return dedupeById([...stacked, ...listed, ...recipeLines]);
}
