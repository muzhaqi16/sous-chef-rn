/**
 * Cooking where no server matches a recipe to the pantry or says what it drew:
 * both read off the rows the phone owns.
 */
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import {
  readOpenedStackIds,
  readPantryItemsIn,
} from '#entities/pantryItem/pantryItemData';
import type {
  IngredientMatch,
  RecipeIngredient,
} from '#entities/recipe/domain/recipe';
import { pieceUnitIn } from '#entities/unit/domain/pieceUnit';
import { unitIndexIn } from '#entities/unit/unitData';
import { matchesOnPhone } from '#features/recipes/domain/cookReview';
import type { RecordedUse } from '#features/recipes/utils/cookOutcome';
import { heldReplica } from '#replica/heldReplica';

/** Each line's draw on the pantry, at `scale` times the amount written. */
export function phoneMatches(
  lines: readonly RecipeIngredient[],
  scale: number,
  pantryId: string,
): IngredientMatch[] {
  const store = heldReplica();
  if (!store) return [];
  const units = unitIndexIn(store);
  return matchesOnPhone(lines, scale, {
    stacks: readPantryItemsIn(store, pantryId),
    opened: readOpenedStackIds(store),
    units,
    piece: pieceUnitIn(units.values()) ?? null,
  });
}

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
