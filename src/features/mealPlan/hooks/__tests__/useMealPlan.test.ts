import { act } from '@testing-library/react-native';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { useStore } from '#store';
import { useMealPlan } from '../useMealPlan';

const PLAN_ID = 'plan-1';

const DINNER = aPlannedMeal({ id: 'mpi-1' });
const LUNCH = aPlannedMeal({
  id: 'mpi-2',
  plannedOn: '2026-01-07',
  mealType: 'LUNCH',
});

const renderPlan = (id: string | null, ...seed: Seed[]) =>
  renderHookOnDevice(() => useMealPlan(id), { seed });

afterEach(() => {
  useStore.setState({ apiReachable: true });
});

describe('useMealPlan', () => {
  it('holds nothing and is not loading with no plan to show', () => {
    const { result } = renderPlan(null);

    expect(result.current.mealPlan).toBeNull();
    expect(result.current.meals).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(result.current.planNotFound).toBe(false);
  });

  it('is loading while the feed can still bring the plan', () => {
    const { result } = renderPlan(PLAN_ID);

    expect(result.current.loading).toBe(true);
    expect(result.current.planNotFound).toBe(false);
  });

  it('is not loading offline, where the plan cannot come', () => {
    useStore.setState({ apiReachable: false });
    const { result } = renderPlan(PLAN_ID);

    expect(result.current.loading).toBe(false);
  });

  it('is not found once the feed holds every plan and this is not one', () => {
    const { result } = renderPlan(PLAN_ID, aMealPlan({ id: 'plan-2' }));

    expect(result.current.planNotFound).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  it('returns a held plan and its meals', () => {
    const { result } = renderPlan(
      PLAN_ID,
      aMealPlan({ id: PLAN_ID, meals: [DINNER, LUNCH] }),
    );

    expect(result.current.mealPlan?.id).toBe(PLAN_ID);
    expect(result.current.meals).toEqual([DINNER, LUNCH]);
    expect(result.current.loading).toBe(false);
    expect(result.current.planNotFound).toBe(false);
  });

  it('follows an edit to the plan and to one of its meals', () => {
    const { result } = renderPlan(
      PLAN_ID,
      aMealPlan({ id: PLAN_ID, meals: [DINNER, LUNCH] }),
    );

    act(() => {
      seedDevice(
        aMealPlan({
          id: PLAN_ID,
          name: 'Renamed',
          meals: [{ ...DINNER, servings: 3 }],
        }),
      );
    });

    expect(result.current.mealPlan?.name).toBe('Renamed');
    expect(result.current.meals).toEqual([{ ...DINNER, servings: 3 }, LUNCH]);
  });
});
