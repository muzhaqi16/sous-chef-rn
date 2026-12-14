import { useState } from 'react';
import {
  useSelectedMealPlanId,
  useSetSelectedMealPlanId,
} from '#store/useAppStore';
import { useMealPlan } from './useMealPlan';

interface UseActiveMealPlanArgs {
  /** Plan the list hook considers current: active > nearest upcoming > latest. */
  currentPlanId: string | null;
  /** The held plans' ids, in display order. */
  planIds: string[];
}

/**
 * Resolves which plan the screen shows: explicit pick, current plan, then the
 * first held — minus ids this session learned are gone. `selectedMealPlanId`
 * is persisted, so a pick of a plan outside the person's reach is dropped.
 */
export function useActiveMealPlan({
  currentPlanId,
  planIds,
}: UseActiveMealPlanArgs) {
  const selectedMealPlanId = useSelectedMealPlanId();
  const setSelectedMealPlanId = useSetSelectedMealPlanId();

  const [unavailablePlanIds, setUnavailablePlanIds] = useState<
    ReadonlySet<string>
  >(() => new Set());

  const activePlanId =
    [selectedMealPlanId, currentPlanId, ...planIds].find(
      (id): id is string => !!id && !unavailablePlanIds.has(id),
    ) ?? null;

  const plan = useMealPlan(activePlanId);

  // Adjusted during render: the id is gone as of this render, so re-deriving
  // `activePlanId` on the immediate re-render stops the screen showing it.
  if (activePlanId && plan.planNotFound) {
    const goneId = activePlanId;
    setUnavailablePlanIds(prev => new Set(prev).add(goneId));
    if (selectedMealPlanId === goneId) {
      setSelectedMealPlanId(null);
    }
  }

  return {
    activePlanId,
    ...plan,
  };
}

export type ActiveMealPlan = ReturnType<typeof useActiveMealPlan>;
