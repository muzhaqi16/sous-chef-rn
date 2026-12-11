import { SHOPPING_LIST_ITEM_TABLE } from '#entities/shoppingList/listRows.generated';
import { useRows } from '#replica/useRow';
import { resolveImageUrl } from '#utils/imageUtils';

/** A line the device holds, as a comparison names it. */
export interface NamedLine {
  readonly id: string;
  readonly name: string;
  readonly photoUrl: string | null;
}

/** The lines of `ids` the device holds, by id; a line it lacks is absent. */
export function useNamedLines(
  ids: readonly string[],
): ReadonlyMap<string, NamedLine> {
  const rows = useRows(SHOPPING_LIST_ITEM_TABLE, ids);
  return new Map(
    rows.flatMap((row): [string, NamedLine][] =>
      row
        ? [
            [
              row.id,
              {
                id: row.id,
                name: row.itemName ?? '',
                photoUrl: resolveImageUrl(row),
              },
            ],
          ]
        : [],
    ),
  );
}
