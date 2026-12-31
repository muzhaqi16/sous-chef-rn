import type { MealPlan } from '#entities/mealPlan/domain/mealPlan';
import {
  useHeldMealPlans,
  useHeldPlanCovering,
} from '#entities/mealPlan/mealPlanData';
import { useIsApiUnavailable } from '#store/useAppStore';
import { useToday } from '#hooks/app/useToday';
import { useHasViewer } from '#hooks/auth/useHasViewer';
import {
  planToOpen,
  resolveCurrentMealPlan,
} from '#features/mealPlan/utils/mealPlanFilters';

const NO_PLANS: readonly MealPlan[] = [];

/**
 * The person's meal plans from the device, newest first, and the one the plan
 * screens open on: the plan covering today, else the nearest upcoming, else the
 * latest.
 */
export function useMealPlans() {
  const today = useToday();
  const offline = useIsApiUnavailable();
  const hasViewer = useHasViewer();
  const { plans, loading, refetch } = useHeldMealPlans({
    active: hasViewer,
    offline,
  });
  // Today's plan can be held ahead of the rest, and is shown without them.
  const early = useHeldPlanCovering(hasViewer && !plans ? today : null);
  const mealPlans = plans ?? (early ? [early] : NO_PLANS);
  return {
    /** Those held: today's alone until the rest are (`hasResult`). */
    mealPlans,
    /** The plan covering today, else the nearest upcoming; none past that. */
    todaysPlan: resolveCurrentMealPlan(mealPlans, today),
    currentPlan: planToOpen(mealPlans, today),
    /** Not every plan the person reaches is held yet, and the server can be asked. */
    loading,
    /** Every plan the person reaches is held: none is an answer. */
    hasResult: plans !== undefined,
    /** No one is using the app, so nothing is held: the screen shows its empty state. */
    skipped: !hasViewer,
    refetch,
  };
}
