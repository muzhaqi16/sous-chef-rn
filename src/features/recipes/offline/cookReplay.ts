import type { LocalWriteOptions } from '#apollo/pendingWrites/useLocalWrite';
import type { ReplayPreparer } from '#apollo/offlineQueue/replayPreparation';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import { eq } from 'drizzle-orm';
import { mealPlanItemRows } from '#entities/mealPlan/mealPlanRows.generated';
import type {
  MarkRecipeAsCookedMutation,
  MarkRecipeAsCookedMutationVariables,
} from '#features/recipes/graphql/recipe.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { isRecord } from '#utils/isRecord';

/** The version of a planned meal the device holds; null when it holds none. */
const heldMealVersion = (id: string): number | null => {
  const store = heldReplica();
  const meal = store
    ? rowDb(store)
        .select({ version: mealPlanItemRows.version })
        .from(mealPlanItemRows)
        .where(eq(mealPlanItemRows.id, id))
        .get()
    : undefined;
  return meal ? meal.version : null;
};

type CookSendOptions = LocalWriteOptions<
  MarkRecipeAsCookedMutation,
  MarkRecipeAsCookedMutationVariables
>;

/**
 * A cook that completes a planned meal sends it at the version the device holds
 * as it goes. One the device holds no version of fails unsent.
 */
export const atHeldMealVersion: CookSendOptions['run'] = (mutate, write) => {
  const { input } = write.variables;
  if (!input.mealPlanItemId) return mutate(write);
  const mealPlanItemVersion = heldMealVersion(input.mealPlanItemId);
  if (mealPlanItemVersion === null) {
    throw new UnreadVersionError('MealPlanItem');
  }
  return mutate({
    ...write,
    variables: { ...write.variables, input: { ...input, mealPlanItemVersion } },
  });
};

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
  const version = heldMealVersion(input.mealPlanItemId);
  return Promise.resolve(
    version === null
      ? variables
      : { ...variables, input: { ...input, mealPlanItemVersion: version } },
  );
};
