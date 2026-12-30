import {
  countOpeningOf,
  type CountOpening,
} from '#entities/pantryItem/domain/countEntry';
import { withItsUnit } from '#entities/pantryItem/domain/pantryItem';
import {
  usePantryItem,
  usePantryItemBatches,
} from '#entities/pantryItem/pantryItemData';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';

/** What a count of a held stack opens on, live; null until its unit is held. */
export function useStackCount(
  pantryItemId: string | null,
): { name: string; pantryId: string; opening: CountOpening } | null {
  const stack = withItsUnit(usePantryItem(pantryItemId));
  const batches = usePantryItemBatches(pantryItemId);
  const system = useReadingSystem();
  return (
    stack && {
      name: stack.name,
      pantryId: stack.pantryId,
      opening: countOpeningOf(stack, batches, system),
    }
  );
}
