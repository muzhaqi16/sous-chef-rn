import { useUser } from '#store/useAppStore';
import type { MealPlan } from '#entities/mealPlan/domain/mealPlan';
import { useViewerMembership } from '#features/home/hooks/useViewerMembership';
import {
  getMealPlanPermissions,
  type MealPlanPermissions,
} from '#features/mealPlan/domain/mealPlanPermissions';

/**
 * Hook that computes permissions for a meal plan based on the current user's
 * identity and home membership.
 */
export function useMealPlanPermissions(
  mealPlan: Pick<MealPlan, 'homeId' | 'ownerId'> | null | undefined,
): MealPlanPermissions {
  const user = useUser();
  const membership = useViewerMembership(mealPlan?.homeId);

  return (() => {
    if (!mealPlan) {
      return {
        canEdit: false,
        canDelete: false,
        canDuplicate: false,
        canGenerateShoppingList: false,
        canSaveAsTemplate: false,
      };
    }

    return getMealPlanPermissions(mealPlan, user?.id, membership?.role);
  })();
}
