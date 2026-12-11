import { useScopeServerState } from '#apollo/feed/rowFeed';
import { useServerChange } from '#replica/useServerChange';
import { MEAL_PLAN_ROWS } from './mealPlanRowFeed';

/** Whether the device holds the server's copy of any of the plan's rows. */
export const useServerHoldsPlan = (planId: string | null): boolean =>
  useScopeServerState(MEAL_PLAN_ROWS, planId) !== null;

/**
 * Runs `changed` each time the server's copy of the plan moves: a feed page
 * or a write's answer landed, never a local edit.
 */
export function usePlanServerChange(
  planId: string | null,
  changed: () => void,
): void {
  const state = useScopeServerState(MEAL_PLAN_ROWS, planId);
  useServerChange(state, changed);
}
