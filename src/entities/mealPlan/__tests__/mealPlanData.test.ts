import { act, renderHook } from '@testing-library/react-native';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { seedDevice } from '#/test-utils/builders/seed';
import { useHeldMealPlans, usePlannedMeals } from '../mealPlanData';

const ONLINE = { active: true, offline: false };

describe('meal plan data', () => {
  it('reads the plans the device holds, in the app’s terms', () => {
    seedDevice(
      aMealPlan({
        id: 'plan-1',
        name: 'Soup week',
        description: 'Something warm',
        planType: 'WEEKLY',
        startDate: '2026-03-09',
        endDate: '2026-03-15',
        homeId: 'home-1',
        servings: 3,
        ownerId: 'user-2',
        creatorId: 'user-3',
        budget: { amount: 90, currencyCode: 'EUR' },
        dietaryProfileId: 'diet-1',
      }),
    );

    const { plans } = renderHook(() => useHeldMealPlans(ONLINE)).result.current;

    // No `version`: the lock a write sends stays with the data layer.
    expect(plans).toEqual([
      {
        id: 'plan-1',
        name: 'Soup week',
        description: 'Something warm',
        planType: 'WEEKLY',
        startDate: '2026-03-09',
        endDate: '2026-03-15',
        homeId: 'home-1',
        servings: 3,
        ownerId: 'user-2',
        creatorId: 'user-3',
        budget: { amount: 90, currencyCode: 'EUR' },
        dietaryProfileId: 'diet-1',
      },
    ]);
  });

  it('orders the plans newest first, and by id within a start day', () => {
    seedDevice(
      aMealPlan({ id: 'b', startDate: '2026-03-02' }),
      aMealPlan({ id: 'c', startDate: '2026-03-09' }),
      aMealPlan({ id: 'a', startDate: '2026-03-02' }),
    );

    const { plans } = renderHook(() => useHeldMealPlans(ONLINE)).result.current;

    expect(plans?.map(plan => plan.id)).toEqual(['c', 'a', 'b']);
  });

  it('follows a plan’s edit, and keeps each other plan’s value', () => {
    seedDevice(aMealPlan({ id: 'a' }), aMealPlan({ id: 'b' }));
    const { result } = renderHook(() => useHeldMealPlans(ONLINE));
    const [first] = result.current.plans ?? [];

    act(() => {
      seedDevice(aMealPlan({ id: 'b', name: 'Renamed' }));
    });

    const [kept, changed] = result.current.plans ?? [];
    expect(kept).toBe(first);
    expect(changed?.name).toBe('Renamed');
  });

  it('reads a plan’s meals in the app’s terms, by day', () => {
    const later = aPlannedMeal({
      id: 'mpi-2',
      date: '2026-01-07',
      mealType: 'LUNCH',
      customMealName: 'Leftovers',
    });
    const cooked = aPlannedMeal({
      id: 'mpi-1',
      recipe: { id: 'recipe-1' },
      customMealName: null,
      servings: 2,
      calories: 640,
      isCompleted: true,
      cookingLogId: 'cook-1',
    });
    seedDevice(
      aMealPlan({ id: 'plan-1', meals: [later, cooked] }),
      aMealPlan({ id: 'plan-2', meals: [aPlannedMeal({ id: 'mpi-3' })] }),
    );

    const meals = renderHook(() => usePlannedMeals('plan-1')).result.current;

    expect(meals).toEqual([cooked, later]);
  });
});
