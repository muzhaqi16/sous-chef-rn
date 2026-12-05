import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { landPlans, planRow } from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { MealType } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { useAddRecipeToMealPlan } from '../useAddRecipeToMealPlan';

const mockCreateItem = jest.fn();

jest.mock('../useMealPlanItemActions', () => ({
  useMealPlanItemActions: jest.fn(() => ({
    createItem: mockCreateItem,
    creating: false,
  })),
}));
jest.mock('#hooks/auth/useIsLoggedOut', () => ({
  useIsLoggedOut: () => false,
}));
jest.mock('#hooks/app/useToday', () => ({ useToday: () => '2025-06-03' }));

const mockToastSuccess = jest.mocked(toastService.success);
const mockToastError = jest.mocked(toastService.error);

const thisWeek = planRow({
  id: 'plan-1',
  startDate: '2025-06-01',
  endDate: '2025-06-07',
});
const nextWeek = planRow({
  id: 'plan-2',
  startDate: '2025-06-08',
  endDate: '2025-06-14',
});

const add = (
  result: { current: ReturnType<typeof useAddRecipeToMealPlan> },
  date: Date,
) =>
  act(async () => {
    await result.current.addRecipeToMealPlan({
      recipeId: 'r-1',
      mealType: MealType.Dinner,
      date,
    });
  });

beforeEach(() => {
  jest.clearAllMocks();
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
});

describe('useAddRecipeToMealPlan', () => {
  it('adds to the plan covering today when none is picked', () => {
    landPlans([nextWeek, thisWeek]);

    const { result } = renderHookWithApollo(() => useAddRecipeToMealPlan());

    expect(result.current.hasPlan).toBe(true);
    expect(result.current.activePlanId).toBe('plan-1');
    expect(result.current.adding).toBe(false);
  });

  it('adds to the picked plan', () => {
    landPlans([thisWeek, nextWeek]);

    const { result } = renderHookWithApollo(() =>
      useAddRecipeToMealPlan({ planId: 'plan-2' }),
    );

    expect(result.current.activePlanId).toBe('plan-2');
  });

  it('creates the meal on the picked day and says so', async () => {
    landPlans([thisWeek]);
    mockCreateItem.mockResolvedValueOnce(true);
    const { result } = renderHookWithApollo(() => useAddRecipeToMealPlan());

    await add(result, new Date(2025, 5, 3));

    // The picked day as a `LocalDate` key, not an instant.
    expect(mockCreateItem).toHaveBeenCalledWith({
      mealPlanId: 'plan-1',
      meal: { recipeId: 'r-1' },
      mealType: 'DINNER',
      date: '2025-06-03',
    });
    expect(mockToastSuccess).toHaveBeenCalledWith('Added to meal plan');
  });

  // Local midnight is the previous UTC day east of UTC, and the last minute is
  // the next UTC day west of it: the picked LOCAL day is the one sent.
  it.each([
    ['its first minute', new Date(2025, 5, 3, 0, 0)],
    ['its last minute', new Date(2025, 5, 3, 23, 59)],
  ])('sends the picked local day at %s', async (_label, picked) => {
    landPlans([thisWeek]);
    mockCreateItem.mockResolvedValueOnce(true);
    const { result } = renderHookWithApollo(() => useAddRecipeToMealPlan());

    await add(result, picked);

    expect(mockCreateItem).toHaveBeenCalledWith(
      expect.objectContaining({ date: '2025-06-03' }),
    );
  });

  it('answers false, with no success, when the create fails', async () => {
    landPlans([thisWeek]);
    mockCreateItem.mockResolvedValueOnce(false);
    const { result } = renderHookWithApollo(() => useAddRecipeToMealPlan());

    await add(result, new Date(2025, 5, 3));

    expect(mockToastSuccess).not.toHaveBeenCalled();
  });

  it('says there is no plan when the device holds none', async () => {
    landPlans([]);
    const { result } = renderHookWithApollo(() => useAddRecipeToMealPlan());

    expect(result.current.hasPlan).toBe(false);

    await add(result, new Date());

    expect(mockCreateItem).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledWith(
      'No active meal plan. Create one first.',
    );
  });
});
