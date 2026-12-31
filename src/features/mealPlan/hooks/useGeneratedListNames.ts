import { useShoppingLists } from '#entities/shoppingList/shoppingListData';

/** The lists a plan generated that the device holds, by name. */
export function useGeneratedListNames(
  listIds: readonly string[],
): { id: string; name: string }[] {
  return useShoppingLists(listIds).map(({ id, name }) => ({ id, name }));
}
