import { useDinnersAround } from '#features/mealPlan/hooks/useDinnersAround';
import { useMealPlanPermissions } from '#features/mealPlan/hooks/useMealPlanPermissions';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';

/**
 * Whether to offer the week planner for the week holding `day`: none of its
 * days still to come has a dinner, and the plan covering today, if there is
 * one, is the person's to change.
 */
export function useWeekPlannerOffer(day?: string): boolean {
  const enabled = useFeatureFlag('weekPlanner');
  const { held, daysPlanned } = useDinnersAround(day);
  const { canEdit } = useMealPlanPermissions(held.todaysPlan);
  return (
    enabled &&
    held.hasResult &&
    daysPlanned.length === 0 &&
    (held.todaysPlan === null || canEdit)
  );
}
