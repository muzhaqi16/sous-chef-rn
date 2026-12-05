import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useToday } from '#hooks/app/useToday';
import { useRowPantry } from '../offline/useRowPantry';

/**
 * One pantry, unfiltered, from the stacks the device holds. The pantry
 * screen's filtered read is `usePantryQuery`.
 */
export function usePantryRead(pantryId: string | null | undefined) {
  const today = useToday();
  const offline = useIsApiUnavailable();
  return useRowPantry({
    pantryId: pantryId?.trim() ? pantryId : null,
    filters: null,
    orderBy: null,
    today,
    offline,
  });
}
