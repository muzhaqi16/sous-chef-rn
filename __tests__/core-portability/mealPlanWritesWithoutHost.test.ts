/**
 * The meal-plan writes the web planner calls, in node with every React Native
 * package unloadable: a recipe added to a plan lands in its rows and reaches
 * the API on the day it was dropped, removing it takes it out again, and each
 * outcome reaches the toast presenter the host registers.
 */
import { act } from 'react';
import { MealType } from '#graphql/generated/schemaTypes';
import { usePlannedMeals } from '#entities/mealPlan/mealPlanData';
import {
  CreateMealPlanItemDocument,
  DeleteMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { useAddRecipeToMealPlan } from '#features/mealPlan/hooks/useAddRecipeToMealPlan';
import { useMealPlanItemActions } from '#features/mealPlan/hooks/useMealPlanItemActions';
import { _setToastDispatch } from '#services/toastService';
import type { ToastOptions } from '#platform/presenters';
import { useStore } from '#store';
import { toDateKey } from '#domain/dateKey';
import { deviceClient } from '#/test-utils/builders/deviceClient';
import { EdgeServer } from '#/test-utils/builders/edgeServer';
import { aMealPlan } from '#/test-utils/builders/mealPlan';
import { renderHookInNode } from './renderInNode';

const PLAN_ID = 'plan-1';

/** An access token the refresh scheduler can read, expiring in an hour. */
const ACCESS_TOKEN = [
  'e30',
  Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }),
  ).toString('base64url'),
  'signature',
].join('.');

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
  startsOn: toDateKey(dayFrom(0)),
  endsOn: toDateKey(dayFrom(6)),
};

/** Creates each meal under the id and on the day the client sent, and removes it. */
const answering = () =>
  new EdgeServer()
    .answersFrom(CreateMealPlanItemDocument, variables => {
      const { id, plannedOn } = variables.input as {
        id: string;
        plannedOn: string;
      };
      return {
        createMealPlanItem: {
          __typename: 'CreateMealPlanItemPayload',
          mealPlanItem: { id, plannedOn, mealPlanId: PLAN_ID },
          mealPlan: {
            id: PLAN_ID,
            ...WEEK,
          },
        },
      };
    })
    .answersFrom(DeleteMealPlanItemDocument, variables => ({
      deleteMealPlanItem: {
        __typename: 'DeleteMealPlanItemPayload',
        mealPlanItem: { id: String((variables.input as { id: string }).id) },
      },
    }));

it('adds a recipe to a plan and removes it, with no React Native', async () => {
  useStore.getState().setAuth(
    {
      id: 'user-1',
      email: 'chef@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    ACCESS_TOKEN,
    'refresh-token',
  );
  const toasts: ToastOptions[] = [];
  _setToastDispatch(toast => {
    toasts.push(toast);
  });
  const server = answering();
  const client = deviceClient({
    seed: [aMealPlan({ id: PLAN_ID, ...WEEK })],
    server,
  });
  const planner = await renderHookInNode(
    () => ({
      add: useAddRecipeToMealPlan({ planId: PLAN_ID }),
      items: useMealPlanItemActions(),
      meals: usePlannedMeals(PLAN_ID).map(meal => [meal.id, meal.plannedOn]),
    }),
    client,
  );
  expect(planner.current.add.hasPlan).toBe(true);

  const day = dayFrom(2);
  let addedOk = false;
  await act(async () => {
    addedOk = await planner.current.add.addRecipeToMealPlan({
      recipeId: 'recipe-1',
      mealType: MealType.Dinner,
      date: day,
    });
  });

  expect(addedOk).toBe(true);
  const [sent] = server.requestsFor(CreateMealPlanItemDocument);
  expect(sent).toEqual({
    input: {
      id: expect.any(String),
      mealPlanId: PLAN_ID,
      meal: { recipeId: 'recipe-1' },
      mealType: MealType.Dinner,
      plannedOn: toDateKey(day),
    },
  });
  const mealId = String((sent?.input as { id: string } | undefined)?.id);
  expect(planner.current.meals).toEqual([[mealId, toDateKey(day)]]);
  expect(toasts.map(toast => toast.type)).toEqual(['success']);

  let removedOk = false;
  await act(async () => {
    removedOk = await planner.current.items.deleteItem(mealId);
  });

  expect(removedOk).toBe(true);
  expect(server.requestsFor(DeleteMealPlanItemDocument)).toEqual([
    { input: { id: mealId } },
  ]);
  expect(planner.current.meals).toEqual([]);
});
