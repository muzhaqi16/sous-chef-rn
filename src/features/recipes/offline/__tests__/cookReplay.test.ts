import { makeCache } from '#apollo/cache';
import type { ReplayContext } from '#apollo/offlineQueue/replayPreparation';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import {
  landPlans,
  planRow,
  recipeDinner,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { MarkRecipeAsCookedDocument } from '#features/recipes/graphql/recipe.generated';
import { withCurrentMealVersion } from '../cookReplay';

const queuedCook = (input: Record<string, unknown>) =>
  makeQueuedMutation({
    ...queuedMutationFor(MarkRecipeAsCookedDocument),
    variables: { input },
  });

const context: ReplayContext = {
  cache: makeCache(),
  unitsRefreshed: false,
  unitIdForSymbol: () => Promise.resolve(undefined),
};

const holdMealAt = (version: number) =>
  landPlans([planRow()], [recipeDinner({ id: 'mpi-1', version })]);

beforeEach(() => {
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
});

describe('a queued planned cook replays', () => {
  it('at the version the device now holds for its meal', async () => {
    holdMealAt(5);
    const cook = queuedCook({
      id: 'log-1',
      mealPlanItemId: 'mpi-1',
      mealPlanItemVersion: 2,
    });

    const variables = await withCurrentMealVersion(cook, context);

    expect(variables.input).toMatchObject({ mealPlanItemVersion: 5 });
  });

  it('as queued when the device no longer holds the meal', async () => {
    holdMealAt(5);
    const cook = queuedCook({ mealPlanItemId: 'gone', mealPlanItemVersion: 2 });

    const variables = await withCurrentMealVersion(cook, context);

    expect(variables).toBe(cook.variables);
  });

  it('as queued when it cooks no planned meal', async () => {
    holdMealAt(5);
    const cook = queuedCook({ id: 'log-1', recipeId: 'r-1' });

    const variables = await withCurrentMealVersion(cook, context);

    expect(variables).toBe(cook.variables);
  });
});
