import type { MealPlanRow } from '#entities/mealPlan/mealPlanRows.generated';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useToday } from '#hooks/app/useToday';
import { useIsLoggedOut } from '#hooks/auth/useIsLoggedOut';
import { useRowMealPlans } from '#features/mealPlan/offline/useRowMealPlans';
import { resolveCurrentMealPlan } from '#features/mealPlan/utils/mealPlanFilters';

const NO_PLANS: MealPlanRow[] = [];

/**
 * The person's meal plans from the device, newest first, and the one the plan
 * screens open on: the plan covering today, else the nearest upcoming, else the
 * latest.
 */
export function useMealPlans() {
  const today = useToday();
  const offline = useIsApiUnavailable();
  const isLoggedOut = useIsLoggedOut();
  const { plans, loading, refetch } = useRowMealPlans({
    active: !isLoggedOut,
    offline,
  });
  const mealPlans = plans ?? NO_PLANS;
  const todaysPlan = resolveCurrentMealPlan(mealPlans, today);
  return {
    mealPlans,
    /** The plan covering today, else the nearest upcoming; none past that. */
    todaysPlan,
    currentPlan: todaysPlan ?? mealPlans[0] ?? null,
    /** Not every plan the person reaches is held yet, and the server can be asked. */
    loading,
    /** Every plan the person reaches is held: none is an answer. */
    hasResult: plans !== undefined,
    /** Signed out, so nothing is held: the screen shows its empty state. */
    skipped: isLoggedOut,
    refetch,
  };
}
