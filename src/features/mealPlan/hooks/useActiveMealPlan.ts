import { useEffect } from 'react';
import { useHeldMealPlan } from '#entities/mealPlan/mealPlanData';
import { isPickCurrent } from '#features/mealPlan/domain/planInView';
import { useToday } from '#hooks/app/useToday';
import { unselectMealPlan } from '#store/accessors';
import { useMealPlanPickedOn, useSelectedMealPlanId } from '#store/useAppStore';
import { useMealPlan } from './useMealPlan';

/**
 * The plan the screen shows: the one picked, else the current one. The pick is
 * persisted, so it is dropped once it left the person's reach, or on a day
 * after it was picked that it does not cover.
 */
export function useActiveMealPlan(currentPlanId: string | null) {
  const pickedPlanId = useSelectedMealPlanId();
  const pickedOn = useMealPlanPickedOn();
  const today = useToday();
  const { plan: picked, notFound } = useHeldMealPlan(pickedPlanId);
  // With no other plan to show, the pick stays whatever its days.
  const isPickOver =
    notFound ||
    (picked !== null &&
      currentPlanId !== null &&
      !isPickCurrent(picked, pickedOn, today));

  useEffect(() => {
    if (pickedPlanId && isPickOver) unselectMealPlan(pickedPlanId);
  }, [pickedPlanId, isPickOver]);

  const activePlanId =
    pickedPlanId && !isPickOver ? pickedPlanId : currentPlanId;
  return { activePlanId, ...useMealPlan(activePlanId) };
}

export type ActiveMealPlan = ReturnType<typeof useActiveMealPlan>;
