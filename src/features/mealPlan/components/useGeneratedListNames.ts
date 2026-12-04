import { SHOPPING_LIST_TABLE } from '#entities/shoppingList/listRows.generated';
import { useRowFragmentList } from '#replica/useRowFragment';
import { UseGeneratedListNames_ShoppingListFragmentDoc } from './useGeneratedListNames.generated';

/** The lists a plan generated that the device holds, by their rows' names. */
export function useGeneratedListNames(
  listIds: readonly string[],
): { id: string; name: string }[] {
  return useRowFragmentList(SHOPPING_LIST_TABLE, {
    fragment: UseGeneratedListNames_ShoppingListFragmentDoc,
    fragmentName: 'useGeneratedListNames_shoppingList',
    ids: listIds,
  }).flatMap(list => (list ? [{ id: list.id, name: list.name }] : []));
}
