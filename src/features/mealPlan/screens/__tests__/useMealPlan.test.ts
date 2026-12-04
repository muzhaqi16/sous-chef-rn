import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  landPlans,
  leftoversLunch,
  planRow,
  recipeDinner,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  landListRows,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { useStore } from '#store';
import { useMealPlan } from '../useMealPlan';

const PLAN_ID = 'plan-1';

beforeEach(() => {
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ apiReachable: true });
});

describe('useMealPlan', () => {
  it('holds nothing and is not loading with no plan to show', () => {
    const { result } = renderHookWithApollo(() => useMealPlan(null));

    expect(result.current.mealPlan).toBeNull();
    expect(result.current.meals).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(result.current.planNotFound).toBe(false);
  });

  it('is loading while the feed can still bring the plan', () => {
    const { result } = renderHookWithApollo(() => useMealPlan(PLAN_ID));

    expect(result.current.loading).toBe(true);
    expect(result.current.planNotFound).toBe(false);
  });

  it('is not loading offline, where the plan cannot come', () => {
    useStore.setState({ apiReachable: false });
    const { result } = renderHookWithApollo(() => useMealPlan(PLAN_ID));

    expect(result.current.loading).toBe(false);
  });

  it('is not found once the feed holds every plan and this is not one', () => {
    landPlans([planRow({ id: 'plan-2' })]);
    const { result } = renderHookWithApollo(() => useMealPlan(PLAN_ID));

    expect(result.current.planNotFound).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  describe('a held plan', () => {
    beforeEach(() => {
      landPlans([planRow({ id: PLAN_ID })], [leftoversLunch(), recipeDinner()]);
    });

    it('returns the plan and every meal, by day', () => {
      const { result } = renderHookWithApollo(() => useMealPlan(PLAN_ID));

      expect(result.current.mealPlan?.id).toBe(PLAN_ID);
      expect(result.current.meals.map(meal => meal.id)).toEqual([
        'mpi-1',
        'mpi-2',
      ]);
      expect(result.current.loading).toBe(false);
    });

    it("follows a meal's own edit", () => {
      const { result } = renderHookWithApollo(() => useMealPlan(PLAN_ID));

      act(() => {
        landListRows([
          { table: 'meal_plan_item', row: { id: 'mpi-1', notes: 'Double it' } },
        ]);
      });

      expect(result.current.meals[0]?.notes).toBe('Double it');
    });

    it("follows the plan's own fields", () => {
      const { result } = renderHookWithApollo(() => useMealPlan(PLAN_ID));

      act(() => {
        landListRows([
          { table: 'meal_plan', row: { id: PLAN_ID, name: 'Renamed' } },
        ]);
      });

      expect(result.current.mealPlan?.name).toBe('Renamed');
    });
  });
});
