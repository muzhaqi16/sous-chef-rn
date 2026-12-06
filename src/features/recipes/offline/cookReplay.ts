import type { ReplayPreparer } from '#apollo/offlineQueue/replayPreparation';
import { eq } from 'drizzle-orm';
import { mealPlanItemRows } from '#entities/mealPlan/mealPlanRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { isRecord } from '#utils/isRecord';

/**
 * A queued cook of a planned meal replays against the meal as the device now
 * holds it. The cook changes only the meal's completion, which the server
 * refuses on its own once another cook took it, so another member's edit to
 * the meal since never strands it.
 */
export const withCurrentMealVersion: ReplayPreparer = mutation => {
  const { variables } = mutation;
  const input: unknown = variables.input;
  if (!isRecord(input) || typeof input.mealPlanItemId !== 'string') {
    return Promise.resolve(variables);
  }
  const store = heldReplica();
  const meal = store
    ? rowDb(store)
        .select({ version: mealPlanItemRows.version })
        .from(mealPlanItemRows)
        .where(eq(mealPlanItemRows.id, input.mealPlanItemId))
        .get()
    : undefined;
  return Promise.resolve(
    meal
      ? { ...variables, input: { ...input, mealPlanItemVersion: meal.version } }
      : variables,
  );
};
