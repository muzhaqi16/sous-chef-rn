import { useRolesOf } from '#entities/home/homeData';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { getMealPlanPermissions } from '#features/mealPlan/domain/mealPlanPermissions';
import { planToOpen } from '#features/mealPlan/utils/mealPlanFilters';
import { useToday } from '#hooks/app/useToday';
import { useUserId } from '#store/useAppStore';
import { useMealPlans } from './useMealPlans';
import { useMealPlanItemActions } from './useMealPlanItemActions';
import { toastService } from '#services/toastService';
import { translateIn } from '#i18n';
import { toDateKey } from '#domain/dateKey';

const t = translateIn('mealPlan');

interface UseAddRecipeToMealPlanOptions {
  planId?: string | null;
}

/** Puts a recipe on a plan: the picked one, or the one to open, of those the person may edit. */
export function useAddRecipeToMealPlan(
  options?: UseAddRecipeToMealPlanOptions,
) {
  const today = useToday();
  const userId = useUserId() ?? null;
  const roles = useRolesOf(userId);
  const mealPlans = useMealPlans().mealPlans.filter(
    plan =>
      getMealPlanPermissions(
        plan,
        userId ?? undefined,
        plan.homeId ? roles.get(plan.homeId) : null,
      ).canEdit,
  );
  const pickedPlan =
    mealPlans.find(plan => plan.id === options?.planId) ?? null;
  const activePlan = options?.planId
    ? pickedPlan
    : planToOpen(mealPlans, today);

  const activePlanId = activePlan?.id ?? null;
  const { createItem, creating } = useMealPlanItemActions();

  const addRecipeToMealPlan = async ({
    recipeId,
    mealType,
    date,
  }: {
    recipeId: string;
    mealType: MealType;
    date: Date;
  }) => {
    if (!activePlanId) {
      toastService.error(t('errors.noActiveMealPlan'));
      return false;
    }
    const added = await createItem({
      mealPlanId: activePlanId,
      meal: { recipeId },
      mealType,
      plannedOn: toDateKey(date),
    });
    if (added) {
      toastService.success(t('toasts.addedToMealPlan'));
      return true;
    }
    return false;
  };

  return {
    addRecipeToMealPlan,
    adding: creating,
    hasPlan: !!activePlanId,
    mealPlans,
    activePlan,
    activePlanId,
  };
}
