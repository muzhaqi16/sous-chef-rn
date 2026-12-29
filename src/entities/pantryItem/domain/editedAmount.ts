import type { StackWithUnit } from './pantryItem';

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
