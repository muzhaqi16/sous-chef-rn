import { useState } from 'react';
import { act } from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { anAccount } from '#/test-utils/builders/account';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  useHeldMealPlan,
  usePlannedMeals,
} from '#entities/mealPlan/mealPlanData';
import {
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { useDuplicateMealPlan } from '../useDuplicateMealPlan';

const t = translateIn('mealPlan');

/**
 * A duplicate is a create plus one create per meal, so these assert on what
 * the device shows and what the server received. Every day is a `LocalDate`
 * key.
 */

/** `plan-1`, a week: a recipe dinner on its first day, leftovers for lunch on its third. */
const thisWeek = aMealPlan({
  id: 'plan-1',
  description: 'A week of food',
  servings: 4,
  budget: { amount: 90, currencyCode: 'USD' },
  homeId: 'home-1',
  meals: [
    aPlannedMeal({
      id: 'mpi-1',
      recipe: { id: 'recipe-1' },
      customMealName: null,
      servings: 2,
      notes: 'double the sauce',
    }),
    aPlannedMeal({ id: 'mpi-2', plannedOn: '2026-01-07', mealType: 'LUNCH' }),
  ],
});

const nextWeek = {
  mealPlanId: 'plan-1',
  newName: 'Week Two',
  newStartDate: '2026-01-12',
  newEndDate: '2026-01-18',
};

/** The duplicate, and the plan `show` names with its meals. */
function onPlans(server: EdgeServer, seed: readonly Seed[] = []) {
  return renderHookOnDevice(
    () => {
      const [shown, show] = useState<string | null>(null);
      const plan = useHeldMealPlan(shown).plan;
      return {
        show,
        plan: plan && {
          name: plan.name,
          startsOn: plan.startsOn,
          endsOn: plan.endsOn,
        },
        meals: usePlannedMeals(shown).map(({ id, plannedOn: date }) => ({
          id,
          date,
        })),
        ...useDuplicateMealPlan(),
      };
    },
    { seed: [anAccount({ id: 'user-1' }), ...seed], link: server.link },
  ).result;
}

/** The id the client minted for the first `document` it sent. */
const mintedId = (server: EdgeServer, document: DocumentNode): string => {
  const [sent] = server.requestsFor(document).map(({ input }) => input);
  return isRecord(sent) && typeof sent.id === 'string' ? sent.id : '';
};

/** The inputs of every meal create sent, oldest first. */
const mealsSent = (server: EdgeServer) =>
  server
    .requestsFor(CreateMealPlanItemDocument)
    .map(({ input }) => (isRecord(input) ? input : {}));

/** The server queueing every create, as the offline queue answers. */
const queueing = () =>
  new EdgeServer()
    .answers(CreateMealPlanDocument, { createMealPlan: null })
    .answers(CreateMealPlanItemDocument, { createMealPlanItem: null });

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  useStore.setState({ apiReachable: true });
});

describe('duplicating a meal plan', () => {
  it('refuses when the device does not hold the source plan, saying so and sending nothing', async () => {
    const server = queueing();
    const plans = onPlans(server);
    expect(plans.current.loading).toBe(false);

    let copy: unknown;
    await act(async () => {
      copy = await plans.current.duplicatePlan(nextWeek);
    });

    expect(copy).toBeNull();
    expect(server.requestsFor(CreateMealPlanDocument)).toEqual([]);
    expect(toastService.error).toHaveBeenCalledWith(t('mealPlan.needsThePlan'));
  });

  it('refuses a range of a different length, saying so and sending nothing', async () => {
    const server = queueing();
    const plans = onPlans(server, [thisWeek]);

    let copy: unknown;
    await act(async () => {
      copy = await plans.current.duplicatePlan({
        ...nextWeek,
        newEndDate: '2026-01-19',
      });
    });

    expect(copy).toBeNull();
    expect(server.requestsFor(CreateMealPlanDocument)).toEqual([]);
    expect(toastService.error).toHaveBeenCalledWith(
      t('duplicatePlan.durationDiffers'),
    );
  });

  it('holds the copied plan offline and sends it with every meal', async () => {
    useStore.setState({ apiReachable: false });
    const server = queueing();
    const plans = onPlans(server, [thisWeek]);

    let copy: unknown;
    await act(async () => {
      copy = await plans.current.duplicatePlan(nextWeek);
    });
    const copyId = mintedId(server, CreateMealPlanDocument);
    act(() => plans.current.show(copyId));

    expect(copy).toEqual({ mealPlanId: copyId, mealCount: 2 });
    // The copy is held under its minted id before any server round trip.
    expect(plans.current.plan).toEqual({
      name: 'Week Two',
      startsOn: '2026-01-12',
      endsOn: '2026-01-18',
    });
    expect(server.requestsFor(CreateMealPlanDocument)).toEqual([
      {
        input: {
          id: copyId,
          name: 'Week Two',
          startsOn: '2026-01-12',
          endsOn: '2026-01-18',
          planType: 'WEEKLY',
          description: 'A week of food',
          servings: 4,
          budgetAmount: { amount: '90', currencyCode: 'USD' },
          homeId: 'home-1',
        },
      },
    ]);
    // One create per meal, each parented to the copy and shifted by a week.
    expect(mealsSent(server)).toEqual([
      {
        id: expect.any(String),
        mealPlanId: copyId,
        plannedOn: '2026-01-12',
        mealType: 'DINNER',
        meal: { recipeId: 'recipe-1' },
        servings: 2,
        notes: 'double the sauce',
      },
      {
        id: expect.any(String),
        mealPlanId: copyId,
        plannedOn: '2026-01-14',
        mealType: 'LUNCH',
        meal: { customMealName: 'Leftovers' },
      },
    ]);
  });

  it('puts every copied meal on the new plan while queued', async () => {
    useStore.setState({ apiReachable: false });
    const server = queueing();
    const plans = onPlans(server, [thisWeek]);

    await act(async () => {
      await plans.current.duplicatePlan(nextWeek);
    });
    act(() => plans.current.show(mintedId(server, CreateMealPlanDocument)));

    expect(plans.current.meals).toEqual(
      mealsSent(server).map(({ id, plannedOn }) => ({ id, date: plannedOn })),
    );
    expect(plans.current.meals.map(meal => meal.date)).toEqual([
      '2026-01-12',
      '2026-01-14',
    ]);
  });

  it('takes refused meals back off the new plan, and reports the failure once in place of the success', async () => {
    const server = new EdgeServer()
      .answers(CreateMealPlanDocument, { createMealPlan: null })
      .answers(CreateMealPlanItemDocument, {
        createMealPlanItem: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'out of range',
          issues: [{ path: 'plannedOn' }],
        },
      });
    const plans = onPlans(server, [thisWeek]);

    await act(async () => {
      await plans.current.duplicatePlan(nextWeek);
    });
    act(() => plans.current.show(mintedId(server, CreateMealPlanDocument)));

    expect(mealsSent(server)).toHaveLength(2);
    expect(plans.current.meals).toEqual([]);
    expect(toastService.success).not.toHaveBeenCalled();
    expect(toastService.error).toHaveBeenCalledTimes(1);
  });

  it('does not expose an offline gate', () => {
    useStore.setState({ apiReachable: false });
    const plans = onPlans(queueing());

    expect('isApiUnavailable' in plans.current).toBe(false);
  });
});
