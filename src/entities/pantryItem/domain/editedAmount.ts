import type { PantryItem, StackWithUnit } from './pantryItem';
import { shownStock } from './stockDisplay';

/** What the edit form reads a stack's unit from. */
export type EditedStack = Pick<
  StackWithUnit,
  'quantity' | 'unit' | 'displayAmount' | 'displayUnit'
>;

/**
 * How the form reads a stack: one of pieces shown in whole dozens in the dozen
 * ("1 doz"), any other by its own quantity in its own unit.
 */
export function editedAmount({
  quantity,
  unit,
  displayAmount,
  displayUnit,
}: EditedStack) {
  if (displayUnit && displayAmount.unitId === displayUnit.id) {
    return { quantity: displayAmount.quantity, unit: displayUnit };
  }
  return { quantity, unit };
}

/**
 * A stack's low-stock levels in the one unit they are shown and typed in: the
 * dozen where each comes out in it, as the amount does, else the stack's own.
 */
export function stockLevels<U extends PantryItem['unit']>({
  minQuantity,
  restockQuantity,
  unit,
  displayUnit,
}: Pick<PantryItem, 'minQuantity' | 'restockQuantity' | 'displayUnit'> & {
  readonly unit: U;
}) {
  const own = { minQuantity, restockQuantity, unit };
  if (!unit || !displayUnit) return own;
  const inDozens = (level: number | null) =>
    level === null ? null : shownStock(level, unit, displayUnit);
  const min = inDozens(minQuantity);
  const restock = inDozens(restockQuantity);
  return [min, restock].every(level => level?.unit.id !== unit.id)
    ? {
        minQuantity: min?.quantity ?? null,
        restockQuantity: restock?.quantity ?? null,
        unit: displayUnit,
      }
    : own;
}
