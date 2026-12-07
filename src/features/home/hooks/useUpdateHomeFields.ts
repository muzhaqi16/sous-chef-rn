import type { HomeChanges } from '#entities/home/domain/home';
import { useUpdateHome } from '../offline/homeWrites';

/**
 * Writes `homeId`'s settings, local-first. `fallback` is the copy a failure
 * shows when its code has none; a form that shows the failure on its field
 * passes `onField`, and nothing else shows it.
 */
export function useUpdateHomeFields(homeId: string) {
  const { updateHome } = useUpdateHome();
  const updateHomeFields = (
    changes: HomeChanges,
    fallback: string,
    options?: { onField?: boolean },
  ) => updateHome(homeId, changes, fallback, options);
  return { updateHomeFields };
}
