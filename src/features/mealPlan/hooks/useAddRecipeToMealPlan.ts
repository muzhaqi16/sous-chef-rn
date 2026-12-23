import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { useMealPlans } from './useMealPlans';
import { useMealPlanItemActions } from './useMealPlanItemActions';
import { toastService } from '#services/toastService';
import { translateIn } from '#i18n';
import { toDateKey } from '#domain/dateKey';

const t = translateIn('mealPlan');

interface UseAddRecipeToMealPlanOptions {
  planId?: string | null;
}

export function useAddRecipeToMealPlan(
  options?: UseAddRecipeToMealPlanOptions,
) {
  const { currentPlan, mealPlans } = useMealPlans();
  const pickedPlan =
    mealPlans.find(plan => plan.id === options?.planId) ?? null;
  const activePlan = options?.planId ? pickedPlan : currentPlan;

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
