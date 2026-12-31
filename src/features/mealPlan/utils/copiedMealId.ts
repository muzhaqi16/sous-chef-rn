import { sha256 } from 'js-sha256';

/**
 * The id the server gives a meal it copies into a new plan. The device gives
 * its copy the same one, so a change made before the plan is sent names the
 * right meal.
 */
export const copiedMealId = (newPlanId: string, sourceMealId: string): string =>
  `m${sha256(`${newPlanId}:${sourceMealId}`).slice(0, 31)}`;
