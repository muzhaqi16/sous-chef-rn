import { useHomesRead } from '#features/home/hooks/useHomesRead';
import { useCurrentHome } from '#features/pantry/hooks/useCurrentHome';
import {
  getPantryPermissions,
  type PantryPermissions,
} from '#features/pantry/domain/pantryPermissions';

/**
 * Used while the home's membership is unknown. "Unknown" is deliberately not
 * "denied": the API is the enforcement point, and failing closed here renders UI
 * that looks live and silently no-ops. A loaded membership still restricts.
 */
const UNKNOWN_MEMBERSHIP_PERMISSIONS: PantryPermissions = {
  canAddItems: true,
  canEditItems: true,
  canRemoveItems: true,
  canCreatePantry: true,
  canDeletePantry: true,
};

/**
 * What the person may do in the home of `pantryId`, else in the selected home:
 * a reminder or a link opens food of any home they are in. Reads through
 * `useCurrentHome`, not `useCurrentPantry`, which would resolve the pantry again.
 */
export function usePantryPermissions(pantryId?: string): PantryPermissions {
  const { homes } = useHomesRead();
  const { currentHome } = useCurrentHome();
  const home =
    pantryId === undefined
      ? currentHome
      : homes?.find(({ pantries }) =>
          pantries.some(({ id }) => id === pantryId),
        );
  const membership = home?.myMembership;

  return membership
    ? getPantryPermissions(membership)
    : UNKNOWN_MEMBERSHIP_PERMISSIONS;
}
