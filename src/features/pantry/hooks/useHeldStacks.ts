import { usePantryItemsOf } from '#entities/pantryItem/pantryItemData';

/**
 * The pantry's stacks of `itemId`, live, and the two a scan's add names: the
 * one whose unit the amount starts in, and the one an add joins.
 */
export function useHeldStacks(
  pantryId: string | null | undefined,
  itemId: string,
) {
  // Oldest first.
  const stacks = usePantryItemsOf(pantryId, itemId);
  // An item can be held both by the carton and in mL: the count leads.
  const seed = stacks.find(stack => stack.unit?.type === 'COUNT') ?? stacks[0];

  return {
    /** The unit the amount starts in; null while the pantry holds none known. */
    seedUnit: seed?.unit ? { id: seed.unit.id, type: seed.unit.type } : null,
    /**
     * The stack an add counted in `unitId` joins, as the API picks it: the
     * oldest in that unit, else the oldest held.
     */
    joinedIn: (unitId: string | null | undefined) =>
      stacks.find(stack => stack.unitId === unitId) ?? stacks[0] ?? null,
  };
}
