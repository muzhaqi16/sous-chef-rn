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

/** A cook's link to its planned meal, at the version the device holds. */
const plannedMealInput = (mealId: string) => {
  const version = heldMealVersion(mealId);
  if (version === null) throw new UnreadVersionError('MealPlanItem');
  return { mealPlanItemId: mealId, mealPlanItemVersion: version };
};

type CookSendOptions = LocalWriteOptions<
  MarkRecipeAsCookedMutation,
  MarkRecipeAsCookedMutationVariables
>;

/**
 * A cook that completes a planned meal names it as it is sent, at the version
 * the device holds then. One the device holds no version of fails unsent.
 */
export const completingMeal = (
  mealId: string | null | undefined,
): Pick<CookSendOptions, 'run'> =>
  mealId
    ? {
        run: (mutate, write) =>
          mutate({
            ...write,
            variables: {
              ...write.variables,
              input: { ...write.variables.input, ...plannedMealInput(mealId) },
            },
          }),
      }
    : {};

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
