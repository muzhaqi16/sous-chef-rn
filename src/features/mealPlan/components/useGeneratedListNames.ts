import { SHOPPING_LIST_TABLE } from '#entities/shoppingList/listRows.generated';
import { useRows } from '#replica/useRow';

/** The lists a plan generated that the device holds, by their rows' names. */
export function useGeneratedListNames(
  listIds: readonly string[],
): { id: string; name: string }[] {
  return useRows(SHOPPING_LIST_TABLE, listIds).flatMap(list =>
    list ? [{ id: list.id, name: list.name }] : [],
  );
}
