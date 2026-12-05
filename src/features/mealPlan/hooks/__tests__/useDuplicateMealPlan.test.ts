import {
  recordMock,
  renderHookWithApollo,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import {
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import {
  heldMealPlan,
  heldPlanMeal,
  heldPlanMeals,
} from '#features/mealPlan/offline/useRowMealPlans';
import { ErrorCode, MealPlanType } from '#graphql/generated/schemaTypes';
import { landPlanSource } from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { useDuplicateMealPlan } from '../useDuplicateMealPlan';

/**
 * A duplicate is a create plus one create per meal, so these assert on the
 * device's rows and on what is sent — the source plan never leaves the device.
 * Every day is a `LocalDate` key.
 */

const SOURCE_ID = 'plan-1';

const nextWeek = {
  mealPlanId: SOURCE_ID,
  newName: 'Week Two',
  newStartDate: '2026-01-12',
  newEndDate: '2026-01-18',
};

const inputIdOf = (vars: Record<string, unknown>): string => {
  const { input } = vars;
  return typeof input === 'object' && input && 'id' in input
    ? String(input.id)
    : '';
};

const createPlanMock = () =>
  recordMock(CreateMealPlanDocument, {
    dataFor: (vars): MockDataFor<typeof CreateMealPlanDocument> => ({
      createMealPlan: {
        __typename: 'CreateMealPlanPayload',
        mealPlan: { __typename: 'MealPlan', id: inputIdOf(vars) },
      },
    }),
  });

/** What the offline queue resolves a queued write with. */
const queuedPlanMock = () =>
  recordMock(CreateMealPlanDocument, { data: { createMealPlan: null } });

const queuedItemMock = () =>
  recordMock(CreateMealPlanItemDocument, {
    data: { createMealPlanItem: null },
  });

const sentIds = (fired: Array<Record<string, unknown>>) => fired.map(inputIdOf);

describe('duplicating a meal plan', () => {
  beforeEach(() => {
    openReplicaForSeeds();
    // The plan's create names its owner from the auth identity.
    useStore.setState({
      user: {
        id: 'user-1',
        email: 'a@b.c',
        displayName: 'A',
        emailVerified: true,
        onBoarded: true,
      },
    });
  });

  afterEach(() => {
    dropReplicaForSeeds();
    useStore.setState({ apiReachable: true, isOnline: true, user: null });
    jest.clearAllMocks();
  });

  it('refuses when the device does not hold the source plan, without firing anything', async () => {
    const plan = createPlanMock();
    const { result } = renderHookWithApollo(() => useDuplicateMealPlan(), {
      operationMocks: [plan.mock],
    });

    expect(await result.current.duplicatePlan(nextWeek)).toBeNull();
    expect(plan.fired).toHaveLength(0);
    expect(toastService.error).toHaveBeenCalled();
  });

  it('refuses a range of a different length without firing anything', async () => {
    landPlanSource();
    const plan = createPlanMock();
    const { result } = renderHookWithApollo(() => useDuplicateMealPlan(), {
      operationMocks: [plan.mock],
    });

    const response = await result.current.duplicatePlan({
      ...nextWeek,
      newEndDate: '2026-01-19',
    });

    expect(response).toBeNull();
    expect(plan.fired).toHaveLength(0);
  });

  it('holds the copied plan offline and creates every meal', async () => {
    useStore.setState({ apiReachable: false });
    landPlanSource();
    const plan = queuedPlanMock();
    const item = queuedItemMock();
    const { result } = renderHookWithApollo(() => useDuplicateMealPlan(), {
      operationMocks: [plan.mock, item.mock],
    });

    const response = await result.current.duplicatePlan(nextWeek);

    expect(response?.mealCount).toBe(2);
    const copyId = response?.mealPlanId ?? '';
    expect(copyId).toBeTruthy();

    // The copy is held under its minted id before any server round trip.
    expect(heldMealPlan(copyId)).toMatchObject({
      name: 'Week Two',
      startDate: '2026-01-12',
      endDate: '2026-01-18',
    });
    expect(plan.fired).toEqual([
      {
        input: {
          id: copyId,
          name: 'Week Two',
          startDate: '2026-01-12',
          endDate: '2026-01-18',
          planType: MealPlanType.Weekly,
          description: 'A week of food',
          servings: 4,
          budgetAmount: { amount: 90, currencyCode: 'USD' },
          homeId: 'home-1',
        },
      },
    ]);

    // One create per meal, each parented to the copy and shifted by a week.
    const sent = item.fired as Array<{
      input: { mealPlanId: string; date: string };
    }>;
    expect(sent.map(f => f.input.mealPlanId)).toEqual([copyId, copyId]);
    expect(sent.map(f => f.input.date)).toEqual(['2026-01-12', '2026-01-14']);
  });

  it('puts every copied meal on the new plan while queued', async () => {
    useStore.setState({ apiReachable: false });
    landPlanSource();
    const item = queuedItemMock();
    const { result } = renderHookWithApollo(() => useDuplicateMealPlan(), {
      operationMocks: [queuedPlanMock().mock, item.mock],
    });

    const response = await result.current.duplicatePlan(nextWeek);

    const meals = heldPlanMeals(response?.mealPlanId ?? '');
    expect(meals.map(meal => meal.id)).toEqual(sentIds(item.fired));
    expect(meals.map(meal => meal.date)).toEqual(['2026-01-12', '2026-01-14']);
  });

  it('takes a refused meal back off the new plan', async () => {
    landPlanSource();
    const refusedItem = recordMock(CreateMealPlanItemDocument, {
      data: {
        createMealPlanItem: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          message: 'out of range',
          issues: [{ path: 'date' }],
        },
      },
    });
    const { result } = renderHookWithApollo(() => useDuplicateMealPlan(), {
      operationMocks: [createPlanMock().mock, refusedItem.mock],
    });

    const response = await result.current.duplicatePlan(nextWeek);

    const refused = sentIds(refusedItem.fired);
    expect(refused).toHaveLength(2);
    for (const id of refused) expect(heldPlanMeal(id)).toBeNull();
    expect(heldPlanMeals(response?.mealPlanId ?? '')).toEqual([]);
  });

  it('does not report success when a copied meal fails to save', async () => {
    landPlanSource();
    const failedItem = recordMock(CreateMealPlanItemDocument, {
      error: new Error('boom'),
    });
    const { result } = renderHookWithApollo(() => useDuplicateMealPlan(), {
      operationMocks: [createPlanMock().mock, failedItem.mock],
    });

    await result.current.duplicatePlan(nextWeek);

    expect(failedItem.fired).toHaveLength(2);
    expect(toastService.success).not.toHaveBeenCalled();
    expect(toastService.error).toHaveBeenCalledTimes(1);
  });

  it('does not expose an offline gate', () => {
    useStore.setState({ apiReachable: false });
    const { result } = renderHookWithApollo(() => useDuplicateMealPlan(), {
      operationMocks: [],
    });

    expect('isApiUnavailable' in result.current).toBe(false);
  });
});
