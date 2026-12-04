/**
 * The meal-plan writes the web planner calls, in node with every React Native
 * package unloadable: a recipe added to a plan lands in its rows and reaches
 * the API on the day it was dropped, removing it takes it out again, and each
 * outcome reaches the toast presenter the host registers.
 */
import { act, createElement } from 'react';
// The renderer React Native Testing Library runs every mobile suite on, which
// this project cannot load: it requires React Native.
import { create } from 'react-test-renderer';
import { MealType } from '#graphql/generated/schemaTypes';
import {
  CreateMealPlanItemDocument,
  DeleteMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { heldPlanMeals } from '#features/mealPlan/offline/useRowMealPlans';
import { useAddRecipeToMealPlan } from '#features/mealPlan/hooks/useAddRecipeToMealPlan';
import { useMealPlanItemActions } from '#features/mealPlan/hooks/useMealPlanItemActions';
import { _setToastDispatch } from '#services/toastService';
import type { ToastOptions } from '#platform/presenters';
import { useStore } from '#store';
import { toDateKey } from '#utils/dateUtils';
import {
  createApolloTestWrapper,
  inputOf,
  recordMock,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { landPlans, planRow } from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';

// The mock provider's render helpers are React Native's; this suite renders
// with react-test-renderer and needs only its Apollo wrapper.
jest.mock('@testing-library/react-native', () => ({}));

const PLAN_ID = 'plan-1';

/** A day `offset` days from today, as the plan stores it. */
const dayFrom = (offset: number): Date => {
  const today = new Date();
  return new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + offset,
  );
};
const WEEK = {
  startDate: toDateKey(dayFrom(0)),
  endDate: toDateKey(dayFrom(6)),
};

interface Planner {
  add: ReturnType<typeof useAddRecipeToMealPlan>;
  items: ReturnType<typeof useMealPlanItemActions>;
}

// Called on every render, so each assertion reads the latest hooks.
const rendered = jest.fn<void, [Planner]>();

function PlannerProbe() {
  rendered({
    add: useAddRecipeToMealPlan({ planId: PLAN_ID }),
    items: useMealPlanItemActions(),
  });
  return null;
}

const current = (): Planner => {
  const [planner] = rendered.mock.lastCall ?? [];
  if (!planner) throw new Error('the probe has not rendered');
  return planner;
};

/** The server creating the meal under the id the client minted. */
const createMock = () =>
  recordMock(CreateMealPlanItemDocument, {
    dataFor: (vars): MockDataFor<typeof CreateMealPlanItemDocument> => ({
      createMealPlanItem: {
        __typename: 'CreateMealPlanItemPayload',
        mealPlanItem: {
          id: String(inputOf(vars).id),
          date: String(inputOf(vars).date),
          mealPlanId: PLAN_ID,
        },
        mealPlan: { id: PLAN_ID, ...WEEK },
      },
    }),
  });

const deleteMock = () =>
  recordMock(DeleteMealPlanItemDocument, {
    dataFor: (vars): MockDataFor<typeof DeleteMealPlanItemDocument> => ({
      deleteMealPlanItem: {
        __typename: 'DeleteMealPlanItemPayload',
        mealPlanItem: { id: String(inputOf(vars).id) },
      },
    }),
  });

/** The plan's meals as [id, day]. */
const planMeals = () =>
  heldPlanMeals(PLAN_ID).map(meal => [meal.id, meal.date]);

beforeAll(() => {
  // react-test-renderer reports updates outside `act` unless told it is a test.
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

beforeEach(() => {
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
});

it('adds a recipe to a plan and removes it, with no React Native', async () => {
  useStore.getState().setAuth(
    {
      id: 'user-1',
      email: 'chef@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    'access-token',
    'refresh-token',
  );
  const toasts: ToastOptions[] = [];
  _setToastDispatch(toast => {
    toasts.push(toast);
  });
  landPlans([planRow({ id: PLAN_ID, ...WEEK })]);
  const added = createMock();
  const removed = deleteMock();
  const Wrapper = createApolloTestWrapper({
    operationMocks: [added.mock, removed.mock],
  });

  let renderer: ReturnType<typeof create> | undefined;
  await act(async () => {
    renderer = create(
      createElement(Wrapper, null, createElement(PlannerProbe)),
    );
  });
  expect(current().add.hasPlan).toBe(true);

  const day = dayFrom(2);
  let addedOk = false;
  await act(async () => {
    addedOk = await current().add.addRecipeToMealPlan({
      recipeId: 'recipe-1',
      mealType: MealType.Dinner,
      date: day,
    });
  });

  expect(addedOk).toBe(true);
  const [sent] = added.fired;
  expect(sent).toEqual({
    input: {
      id: expect.any(String),
      mealPlanId: PLAN_ID,
      meal: { recipeId: 'recipe-1' },
      mealType: MealType.Dinner,
      date: toDateKey(day),
    },
  });
  const mealId = String(inputOf(sent ?? {}).id);
  expect(planMeals()).toEqual([[mealId, toDateKey(day)]]);
  expect(toasts.map(toast => toast.type)).toEqual(['success']);

  let removedOk = false;
  await act(async () => {
    removedOk = await current().items.deleteItem(mealId);
  });

  expect(removedOk).toBe(true);
  expect(removed.fired).toEqual([{ input: { id: mealId } }]);
  expect(planMeals()).toEqual([]);

  // A mounted hook keeps its timers, such as the midnight rollover.
  await act(async () => {
    renderer?.unmount();
  });
});
