import { copiedRowId } from '#utils/copiedRowId';

/** The id of a meal copied into a new plan. */
export const copiedMealId = (newPlanId: string, sourceMealId: string): string =>
  copiedRowId('m', newPlanId, sourceMealId);
