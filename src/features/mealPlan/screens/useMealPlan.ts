import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useRowMealPlan } from '#features/mealPlan/offline/useRowMealPlans';

/**
 * One plan and its meals from the device. A plan not held yet is loading while
 * the feed can still bring it; one outside the person's reach is not found.
 */
export function useMealPlan(id: string | null) {
  const offline = useIsApiUnavailable();
  const { plan, meals, notFound, refetch } = useRowMealPlan(id);
  return {
    mealPlan: plan,
    meals,
    planNotFound: notFound,
    loading: !!id && !plan && !notFound && !offline,
    refetch,
  };
}
