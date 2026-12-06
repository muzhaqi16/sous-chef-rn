import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { useRow } from '#replica/useRow';

/** A stack's row, live; null until the device holds all of it. */
export const useStackRow = (id: string | null) => useRow(PANTRY_ITEM_TABLE, id);
