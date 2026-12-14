import { useIsApiUnavailable } from '#store/useAppStore';
import {
  useHeldMealPlan,
  usePlannedMeals,
} from '#entities/mealPlan/mealPlanData';
import { useFeedStalled } from '#hooks/data/feedState';

/**
 * One plan and its meals from the device. A plan not held yet is loading while
 * the feed can still bring it; one outside the person's reach is not found.
 */
export function useMealPlan(id: string | null) {
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const { plan, notFound, refetch } = useHeldMealPlan(id);
  const meals = usePlannedMeals(id);
  return {
    mealPlan: plan,
    meals,
    planNotFound: notFound,
    loading: !!id && !plan && !notFound && !offline && !stalled,
    refetch,
  };
}
