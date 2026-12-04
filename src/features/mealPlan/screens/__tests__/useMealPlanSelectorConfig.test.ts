import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { planRow } from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import type { MealPlanRow } from '#entities/mealPlan/mealPlanRows.generated';
import { MealPlanType } from '#graphql/generated/schemaTypes';
import {
  EMPTY_MEAL_PLAN_FILTERS,
  type MealPlanFilterState,
} from '#features/mealPlan/utils/mealPlanFilters';
import { useMealPlanSelectorConfig } from '../useMealPlanSelectorConfig';

// The device's calendar day, pinned.
const TODAY = '2026-03-10';
jest.mock('#hooks/app/useToday', () => ({ useToday: () => '2026-03-10' }));

const weekly = planRow({
  id: 'weekly',
  name: 'Soup week',
  planType: MealPlanType.Weekly,
});
const monthly = planRow({
  id: 'monthly',
  name: 'Batch month',
  planType: MealPlanType.Monthly,
});

const renderSelector = (
  filters: MealPlanFilterState,
  plans: MealPlanRow[] = [weekly, monthly],
) =>
  renderHookWithApollo(() =>
    useMealPlanSelectorConfig({
      plans,
      filters,
      selectedMealPlanId: null,
      loading: false,
      setSelectedMealPlanId: jest.fn(),
      selectorRef: { current: null },
      toCreateMealPlan: jest.fn(),
      onCreateFromTemplate: jest.fn(),
      onCreateTemplate: jest.fn(),
    }),
  );

const ids = (plans: ReadonlyArray<{ id: string }>) => plans.map(p => p.id);

beforeEach(() => {
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
});

describe('useMealPlanSelectorConfig', () => {
  it('lists every held plan when no filter is set', () => {
    const { result } = renderSelector(EMPTY_MEAL_PLAN_FILTERS);

    expect(ids(result.current.data)).toEqual(['weekly', 'monthly']);
  });

  it('narrows to a plan type on the device', () => {
    const { result } = renderSelector({
      ...EMPTY_MEAL_PLAN_FILTERS,
      planType: MealPlanType.Monthly,
    });

    expect(ids(result.current.data)).toEqual(['monthly']);
  });

  it('narrows to a trimmed search on the device', () => {
    const { result } = renderSelector({
      ...EMPTY_MEAL_PLAN_FILTERS,
      search: ' soup ',
    });

    expect(ids(result.current.data)).toEqual(['weekly']);
  });

  // Judged on the day the device states.
  it('counts a plan active through its last day, and not the day after', () => {
    const week = (id: string, startDate: string, endDate: string) =>
      planRow({ id, planType: MealPlanType.Weekly, startDate, endDate });

    const { result } = renderSelector(
      { ...EMPTY_MEAL_PLAN_FILTERS, activeOnly: true },
      [
        week('ended-yesterday', '2026-03-03', '2026-03-09'),
        week('ends-today', '2026-03-04', TODAY),
        week('starts-today', TODAY, '2026-03-16'),
        week('only-today', TODAY, TODAY),
        week('starts-tomorrow', '2026-03-11', '2026-03-17'),
      ],
    );

    expect(ids(result.current.data)).toEqual([
      'ends-today',
      'starts-today',
      'only-today',
    ]);
  });
});
