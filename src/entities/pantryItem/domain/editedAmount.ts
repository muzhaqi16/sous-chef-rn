import type { StackWithUnit } from './pantryItem';

/** What the edit form reads a stack's amount from. */
export type EditedStack = Pick<
  StackWithUnit,
  'quantity' | 'unit' | 'displayAmount' | 'displayUnit'
>;

/**
 * What the form edits: a stack of pieces shown in whole dozens edits as dozens
 * ("1 doz"), stated in the dozen; any other stack edits its own quantity in its
 * own unit.
 */
export function editedAmount({
  quantity,
  unit,
  displayAmount,
  displayUnit,
}: EditedStack) {
  if (displayUnit && displayAmount.unitId === displayUnit.id) {
    return {
      quantity: displayAmount.quantity,
      unit: displayUnit,
      statedIn: displayUnit,
    };
  }
  return { quantity, unit, statedIn: null };
}
