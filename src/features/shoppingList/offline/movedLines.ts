import { firstNonBlank } from '#domain/firstNonBlank';
import { SHOPPING_LIST_ITEM_TABLE } from '#entities/shoppingList/listRows.generated';
import { heldRow } from '#replica/useRow';

/** The lines among `ids` moved to the pantry: stamped, or gone from the list. */
const movedAmong = (ids: readonly string[]): ReadonlySet<string> =>
  new Set(
    ids.filter(id => {
      const line = heldRow(SHOPPING_LIST_ITEM_TABLE, id);
      return !line || line.purchaseInfo.movedToPantryAt;
    }),
  );

/**
 * A move of `ids` as the phone holds it, read before it is made: what each line
 * is called, and what the move did once it was made. A list in no home with a
 * pantry moves none of its lines.
 */
export function movesOnPhone(ids: readonly string[]) {
  const before = movedAmong(ids);
  const names = new Map(
    ids.map(id => [id, heldRow(SHOPPING_LIST_ITEM_TABLE, id)?.itemName]),
  );
  return {
    nameOf: (id: string) => firstNonBlank(names.get(id)),
    outcome: () => {
      const after = movedAmong(ids);
      return {
        moved: ids.filter(id => after.has(id) && !before.has(id)).length,
        alreadyThere: before.size,
        left: ids.filter(id => !after.has(id)),
      };
    },
  };
}
