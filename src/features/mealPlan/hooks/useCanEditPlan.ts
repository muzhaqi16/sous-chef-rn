import type { MealPlan } from '#entities/mealPlan/domain/mealPlan';
import { useViewerHomeRoles } from '#features/home/hooks/useViewerMembership';
import { getMealPlanPermissions } from '#features/mealPlan/domain/mealPlanPermissions';
import { useUserId } from '#store/useAppStore';

/** Whether the signed-in person may change a plan, where a screen reads several. */
export function useCanEditPlan(): (
  plan: Pick<MealPlan, 'homeId' | 'ownerId'>,
) => boolean {
  const userId = useUserId();
  const { roles } = useViewerHomeRoles();
  return plan =>
    getMealPlanPermissions(
      plan,
      userId,
      plan.homeId ? roles.get(plan.homeId) : null,
    ).canEdit;
}
