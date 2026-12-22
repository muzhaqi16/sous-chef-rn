import { useUser } from '#store/useAppStore';
import type { MealPlan } from '#entities/mealPlan/domain/mealPlan';
import { useHeldHome } from '#features/home/hooks/useHeldHome';
import { useViewerMembership } from '#features/home/hooks/useViewerMembership';
import {
  getMealPlanPermissions,
  isMealPlanOwner,
  type MealPlanPermissions,
} from '#features/mealPlan/domain/mealPlanPermissions';

export interface ViewerMealPlanPermissions extends MealPlanPermissions {
  /**
   * Whether the device holds what decides them. Until it does, a right not
   * granted is unanswered, never a refusal.
   */
  known: boolean;
}

/** What the signed-in person may do with a meal plan. */
export function useMealPlanPermissions(
  mealPlan: Pick<MealPlan, 'homeId' | 'ownerId'> | null | undefined,
): ViewerMealPlanPermissions {
  const user = useUser();
  const membership = useViewerMembership(mealPlan?.homeId);

  const home = useHeldHome(mealPlan?.homeId ?? null);

  if (!mealPlan) {
    return {
      canEdit: false,
      canDelete: false,
      canDuplicate: false,
      canGenerateShoppingList: false,
      canSaveAsTemplate: false,
      known: false,
    };
  }

  return {
    ...getMealPlanPermissions(mealPlan, user?.id, membership?.role),
    known:
      !mealPlan.homeId ||
      isMealPlanOwner(mealPlan, user?.id) ||
      !!membership ||
      !!home,
  };
}
