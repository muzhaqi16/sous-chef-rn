import { defaultPantryOf } from '#domain/homePantries';
import { usePantriesOf } from '#entities/home/homeData';
import type { CookPantry } from '#features/recipes/types';
import { useSelectedHomeId, useSelectedPantryId } from '#store/useAppStore';

/**
 * The pantry a plan's meals are cooked and shopped for from. The API lets a
 * home's plan draw on that home's pantries alone, so a plan of a home that is
 * not the selected one uses that home's own.
 */
export function usePlanPantry(planHomeId: string | null): CookPantry {
  const homeId = useSelectedHomeId();
  const pantryId = useSelectedPantryId();
  const otherHomeId = planHomeId === homeId ? null : planHomeId;
  const pantries = usePantriesOf(otherHomeId);
  return otherHomeId
    ? {
        homeId: otherHomeId,
        pantryId: defaultPantryOf({ pantries })?.id ?? null,
      }
    : { homeId, pantryId };
}
