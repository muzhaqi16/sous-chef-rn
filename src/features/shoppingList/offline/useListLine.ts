import { useRow } from '#replica/useRow';
import { SHOPPING_LIST_ITEM_TABLE } from '#entities/shoppingList/listRows.generated';

/** One line's row, live; null until the device holds all of it. */
export const useListLine = (id: string | null) =>
  useRow(SHOPPING_LIST_ITEM_TABLE, id);
