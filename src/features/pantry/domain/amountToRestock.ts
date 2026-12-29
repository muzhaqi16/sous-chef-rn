import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { buyableAmount } from '#entities/unit/domain/buyableAmount';
import type { MeasuringUnit } from '#entities/unit/domain/conversion';

/**
 * What to buy of a stack, in its own unit: what it is short of its restock
 * level (twice its low mark where only that is set), at least 1, as a shop
 * sells it. Null for a few spoons, which are listed with no amount.
 */
export function amountToRestock(
  {
    heldQuantity,
    minQuantity,
    restockQuantity,
  }: Pick<PantryItem, 'heldQuantity' | 'minQuantity' | 'restockQuantity'>,
  unit: MeasuringUnit | null,
): number | null {
  const level = restockQuantity ?? 2 * (minQuantity ?? 0);
  return buyableAmount(Math.max(1, level - heldQuantity), unit);
}
