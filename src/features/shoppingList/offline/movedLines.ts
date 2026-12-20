import { SHOPPING_LIST_ITEM_TABLE } from '#entities/shoppingList/listRows.generated';
import { heldRow } from '#replica/useRow';

/** The lines among `ids` the phone holds as moved to the pantry. */
const movedAmong = (ids: readonly string[]): ReadonlySet<string> =>
  new Set(
    ids.filter(
      id => heldRow(SHOPPING_LIST_ITEM_TABLE, id)?.purchaseInfo.movedToPantryAt,
    ),
  );

/**
 * What a move of `ids` does on the phone: read before it is made, then asked
 * once it was. A list in no home with a pantry moves none of its lines.
 */
export function movesOnPhone(ids: readonly string[]) {
  const before = movedAmong(ids);
  return () => {
    const after = movedAmong(ids);
    return {
      moved: ids.filter(id => after.has(id) && !before.has(id)).length,
      alreadyThere: before.size,
      leftNames: ids
        .filter(id => !after.has(id))
        .map(id => heldRow(SHOPPING_LIST_ITEM_TABLE, id)?.itemName ?? ''),
    };
  };
}
