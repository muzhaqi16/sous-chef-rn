import { useEffect } from 'react';
import { useHeldMealPlan } from '#entities/mealPlan/mealPlanData';
import { unselectMealPlan } from '#store/accessors';
import { useSelectedMealPlanId } from '#store/useAppStore';
import { useMealPlan } from './useMealPlan';

/**
 * The plan the screen shows: the one picked, else the current one. The pick is
 * persisted, so one that left the person's reach is dropped.
 */
export function useActiveMealPlan(currentPlanId: string | null) {
  const pickedPlanId = useSelectedMealPlanId();
  const isPickGone = useHeldMealPlan(pickedPlanId).notFound;

  useEffect(() => {
    if (pickedPlanId && isPickGone) unselectMealPlan(pickedPlanId);
  }, [pickedPlanId, isPickGone]);

  const activePlanId =
    pickedPlanId && !isPickGone ? pickedPlanId : currentPlanId;
  return { activePlanId, ...useMealPlan(activePlanId) };
}

export type ActiveMealPlan = ReturnType<typeof useActiveMealPlan>;
