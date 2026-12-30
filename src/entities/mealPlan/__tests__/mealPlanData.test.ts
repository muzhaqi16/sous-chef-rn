import { act, renderHook } from '@testing-library/react-native';
import {
  aMealPlan,
  aPlannedMeal,
  aPlanNotRead,
} from '#/test-utils/builders/mealPlan';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  useHeldMealPlans,
  useHeldPlanCovering,
  usePlannedMeals,
} from '../mealPlanData';

const ONLINE = { active: true, offline: false };

describe('meal plan data', () => {
  it('reads the plans the device holds, in the app’s terms', () => {
    seedDevice(
      aMealPlan({
        id: 'plan-1',
        name: 'Soup week',
        description: 'Something warm',
        planType: 'WEEKLY',
        startsOn: '2026-03-09',
        endsOn: '2026-03-15',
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
        startsOn: '2026-03-09',
        endsOn: '2026-03-15',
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
      aMealPlan({ id: 'b', startsOn: '2026-03-02' }),
      aMealPlan({ id: 'c', startsOn: '2026-03-09' }),
      aMealPlan({ id: 'a', startsOn: '2026-03-02' }),
    );

    const { plans } = renderHook(() => useHeldMealPlans(ONLINE)).result.current;

    expect(plans?.map(plan => plan.id)).toEqual(['c', 'a', 'b']);
  });

  it('names the plan covering a day before every plan is held, as the API picks it', () => {
    const covering = (id: string, startsOn: string, createdAt: string) =>
      aMealPlan({ id, startsOn, endsOn: '2026-03-15', createdAt });
    seedDevice(
      covering('earlier', '2026-03-02', '2026-03-04T08:00:00.000Z'),
      covering('made-first', '2026-03-09', '2026-03-01T08:00:00.000Z'),
      covering('made-last', '2026-03-09', '2026-03-02T08:00:00.000Z'),
      aPlanNotRead,
    );
    const planOn = (day: string | null) =>
      renderHook(() => useHeldPlanCovering(day)).result.current?.id;

    expect(planOn('2026-03-15')).toBe('made-last');
    expect(planOn('2026-03-08')).toBe('earlier');
    expect(planOn('2026-03-16')).toBeUndefined();
    expect(planOn(null)).toBeUndefined();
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
      plannedOn: '2026-01-07',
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
