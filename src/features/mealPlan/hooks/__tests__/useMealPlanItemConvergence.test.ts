import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import {
  landPlans,
  planRow,
  recipeDinner,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { CreateMealPlanItemDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import { heldPlanMeals } from '#features/mealPlan/offline/useRowMealPlans';
import { MealType } from '#graphql/generated/schemaTypes';
import { useMealPlanItemActions } from '../useMealPlanItemActions';

const PLAN_ID = 'plan-1';
const HELD_ID = 'held-meal-1';
const DAY = '2026-09-29';

beforeEach(() => {
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
});

/**
 * A recipe meal is unique on (plan, date, meal type, recipe): adding one the
 * plan already holds answers with the held row, under its own id.
 */
describe('adding a recipe meal the plan already holds', () => {
  it('withdraws the minted meal and shows only the held one', async () => {
    landPlans(
      [
        planRow({
          id: PLAN_ID,
          startDate: '2026-09-28',
          endDate: '2026-10-04',
        }),
      ],
      [
        recipeDinner({
          id: HELD_ID,
          mealPlanId: PLAN_ID,
          date: DAY,
          recipe: { __typename: 'Recipe', version: 1, id: 'recipe-1' },
        }),
      ],
    );
    const create = recordMock(CreateMealPlanItemDocument, {
      data: {
        createMealPlanItem: {
          __typename: 'CreateMealPlanItemPayload',
          mealPlanItem: {
            __typename: 'MealPlanItem',
            id: HELD_ID,
            mealPlanId: PLAN_ID,
            date: DAY,
          },
        },
      },
    });
    const { result } = renderHookWithApollo(() => useMealPlanItemActions(), {
      operationMocks: [create.mock],
    });

    await act(async () => {
      await result.current.createItem({
        mealPlanId: PLAN_ID,
        meal: { recipeId: 'recipe-1' },
        mealType: MealType.Dinner,
        date: DAY,
      });
    });

    const [sent] = create.fired;
    const mintedId = (sent?.input as { id: string } | undefined)?.id;
    expect(mintedId).toBeDefined();
    expect(mintedId).not.toBe(HELD_ID);
    // The held meal once, and none for the minted.
    expect(heldPlanMeals(PLAN_ID).map(meal => meal.id)).toEqual([HELD_ID]);
  });
});
