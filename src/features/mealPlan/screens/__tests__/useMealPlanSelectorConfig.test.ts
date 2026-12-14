import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { EMPTY_MEAL_PLAN_FILTERS } from '#features/mealPlan/utils/mealPlanFilters';
import { useMealPlanSelectorConfig } from '../useMealPlanSelectorConfig';

type ListedPlan = Parameters<
  typeof useMealPlanSelectorConfig
>[0]['plans'][number];

/** A week's plan of the person's own, as the plan screen hands it over. */
const week = (id: string, startDate: string, endDate: string): ListedPlan => ({
  id,
  name: id,
  description: null,
  planType: 'WEEKLY',
  startsOn: startDate,
  endsOn: endDate,
  homeId: null,
});

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 2, 10, 12) });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useMealPlanSelectorConfig', () => {
  // The filters' rules are `mealPlanFilters`'; the day is the device's.
  it('narrows the list to the plans active on the device’s day', () => {
    const { result } = renderHookOnDevice(() =>
      useMealPlanSelectorConfig({
        plans: [
          week('ended-yesterday', '2026-03-03', '2026-03-09'),
          week('ends-today', '2026-03-04', '2026-03-10'),
          week('starts-tomorrow', '2026-03-11', '2026-03-17'),
        ],
        filters: { ...EMPTY_MEAL_PLAN_FILTERS, activeOnly: true },
        selectedMealPlanId: null,
        loading: false,
        setSelectedMealPlanId: jest.fn(),
        selectorRef: { current: null },
        toCreateMealPlan: jest.fn(),
        onCreateFromTemplate: jest.fn(),
        onCreateTemplate: jest.fn(),
      }),
    );

    expect(result.current.data.map(plan => plan.id)).toEqual(['ends-today']);
  });
});
