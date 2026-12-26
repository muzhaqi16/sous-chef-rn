/**
 * Cooking where no server matches a recipe to the pantry or says what it drew:
 * both read off the rows the phone owns.
 */
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import {
  readOpenedStackIds,
  readPantryItemsIn,
} from '#entities/pantryItem/pantryItemData';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
} from '#entities/pantryItem/pantryRows.generated';
import { pieceUnitIn } from '#entities/unit/domain/pieceUnit';
import { unitIndexIn } from '#entities/unit/unitData';
import { UNIT_TABLE } from '#entities/unit/unitRows.generated';
import type { PhonePantry } from '#features/recipes/domain/cookReview';
import type { RecordedUse } from '#features/recipes/utils/cookOutcome';
import { heldReplica } from '#replica/heldReplica';
import { useTableRead } from '#replica/useLiveRows';

const PHONE_PANTRY_TABLES = [
  PANTRY_ITEM_TABLE.name,
  PANTRY_ITEM_BATCH_TABLE.name,
  UNIT_TABLE.name,
];

/** The pantry a phone matches a recipe to, live; null with no pantry named. */
export const usePhonePantry = (pantryId: string | null): PhonePantry | null =>
  useTableRead<PhonePantry | null>(
    pantryId ? heldReplica() : null,
    PHONE_PANTRY_TABLES,
    `phonePantry:${pantryId ?? ''}`,
    store => {
      const units = unitIndexIn(store);
      return {
        stacks: pantryId ? readPantryItemsIn(store, pantryId) : [],
        opened: readOpenedStackIds(store),
        units,
        piece: pieceUnitIn(units.values()) ?? null,
      };
    },
    null,
  );

/** What a cook drew: what each stack held `before` it, less what it holds now. */
export function phoneUses(
  pantryId: string,
  before: ReadonlyMap<string, PantryItem>,
): RecordedUse[] {
  const store = heldReplica();
  if (!store) return [];
  const now = new Map(
    readPantryItemsIn(store, pantryId).map(stack => [stack.id, stack]),
  );
  return [...before.values()].flatMap(({ id, heldQuantity, unit }) => {
    const stackLeft = now.get(id)?.heldQuantity ?? heldQuantity;
    const quantityUsed = heldQuantity - stackLeft;
    return quantityUsed > 0
      ? [{ pantryItemId: id, quantityUsed, unit, stackLeft }]
      : [];
  });
}
